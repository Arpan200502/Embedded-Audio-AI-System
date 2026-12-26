import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type { RefObject } from "react";
import type {
  MicrophoneError,
  MicrophoneOption,
  MicrophonePermissionState,
} from "../components/recording/types";
import { computeRms, normalizeRms } from "../utils/audioLevel";
import {
  checkMicrophoneSupport,
  mapMicrophoneError,
  microphoneConstraints,
  microphoneError,
} from "../utils/recording";

const STORAGE_KEY = "vox.microphone.v1";

const SYSTEM_DEFAULT: MicrophoneOption = {
  id: "",
  label: "System default microphone",
  isDefault: true,
  isFallback: true,
};

function readStoredSelection(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function persistSelection(id: string) {
  try {
    if (id) {
      window.localStorage.setItem(STORAGE_KEY, id);
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage can be unavailable in private browsing; selection still works in memory.
  }
}

function mapPermissionState(state: PermissionState): MicrophonePermissionState {
  if (state === "granted" || state === "denied" || state === "prompt") {
    return state;
  }
  return "unavailable";
}

function buildOptions(devices: MediaDeviceInfo[]): MicrophoneOption[] {
  const inputs = devices.filter((device) => device.kind === "audioinput");
  const realInputs = inputs.filter(
    (device) =>
      Boolean(device.deviceId) &&
      device.deviceId !== "default" &&
      device.deviceId !== "communications",
  );

  if (realInputs.length === 0) {
    return [{ ...SYSTEM_DEFAULT }];
  }

  return [
    { ...SYSTEM_DEFAULT, isFallback: false },
    ...realInputs.map((device, index) => ({
      id: device.deviceId,
      label: device.label.trim() || `Microphone ${index + 1}`,
      isDefault: false,
      isFallback: false,
    })),
  ];
}

export function useMicrophones() {
  const [options, setOptions] = useState<MicrophoneOption[]>([
    { ...SYSTEM_DEFAULT },
  ]);
  const [selectedId, setSelectedId] = useState("");
  const [permission, setPermission] =
    useState<MicrophonePermissionState>("checking");
  const [savedUnavailable, setSavedUnavailable] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<MicrophoneError | null>(null);

  const selectedIdRef = useRef("");
  const savedSelectionRef = useRef<string | null>(null);
  if (savedSelectionRef.current === null) {
    savedSelectionRef.current = readStoredSelection();
  }

  const meterRef = useRef<HTMLDivElement | null>(null);
  const testStreamRef = useRef<MediaStream | null>(null);
  const testContextRef = useRef<AudioContext | null>(null);
  const testSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const testAnalyserRef = useRef<AnalyserNode | null>(null);
  const testSinkRef = useRef<GainNode | null>(null);
  const animationRef = useRef<number | null>(null);
  const testTokenRef = useRef(0);

  const refreshDevices = useCallback(async () => {
    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;

    if (
      !mediaDevices ||
      typeof mediaDevices.enumerateDevices !== "function"
    ) {
      setOptions([{ ...SYSTEM_DEFAULT }]);
      return;
    }

    try {
      const devices = await mediaDevices.enumerateDevices();
      const nextOptions = buildOptions(devices);
      const realDeviceIds = new Set(
        nextOptions
          .filter((option) => !option.isDefault)
          .map((option) => option.id),
      );
      const savedId = savedSelectionRef.current ?? "";

      setOptions(nextOptions);

      if (realDeviceIds.size === 0) {
        // Device IDs are not exposed until permission is granted. Ask for the
        // default device for now while keeping the persisted choice to restore.
        selectedIdRef.current = "";
        setSelectedId("");
        return;
      }

      if (savedId && realDeviceIds.has(savedId)) {
        selectedIdRef.current = savedId;
        setSelectedId(savedId);
        setSavedUnavailable(false);
        return;
      }

      if (savedId && !realDeviceIds.has(savedId)) {
        savedSelectionRef.current = "";
        selectedIdRef.current = "";
        setSelectedId("");
        persistSelection("");
        setSavedUnavailable(true);
        return;
      }

      selectedIdRef.current = "";
      setSelectedId("");
      setSavedUnavailable(false);
    } catch {
      setOptions([{ ...SYSTEM_DEFAULT }]);
    }
  }, []);

  const stopTest = useCallback(() => {
    testTokenRef.current += 1;

    if (animationRef.current !== null) {
      window.cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }

    testSourceRef.current?.disconnect();
    testAnalyserRef.current?.disconnect();
    testSinkRef.current?.disconnect();
    testSourceRef.current = null;
    testAnalyserRef.current = null;
    testSinkRef.current = null;

    testStreamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });
    testStreamRef.current = null;

    const audioContext = testContextRef.current;
    testContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close().catch(() => undefined);
    }

    if (meterRef.current) {
      meterRef.current.style.transform = "scaleX(0)";
    }

    setTesting(false);
  }, []);

  const notifyPermissionGranted = useCallback(() => {
    setPermission("granted");
    void refreshDevices();
  }, [refreshDevices]);

  const notifyPermissionDenied = useCallback(() => {
    setPermission("denied");
  }, []);

  const selectDevice = useCallback(
    (id: string) => {
      stopTest();
      setTestError(null);
      setSavedUnavailable(false);
      savedSelectionRef.current = id;
      selectedIdRef.current = id;
      setSelectedId(id);
      persistSelection(id);
    },
    [stopTest],
  );

  const startTest = useCallback(async () => {
    stopTest();
    const token = testTokenRef.current;
    setTestError(null);

    const supportError = checkMicrophoneSupport();
    if (supportError) {
      setTestError(supportError);
      return;
    }

    setTesting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: microphoneConstraints(selectedIdRef.current),
      });

      if (testTokenRef.current !== token) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      testStreamRef.current = stream;

      const track = stream.getAudioTracks()[0];
      if (track) {
        track.addEventListener(
          "ended",
          () => {
            if (testTokenRef.current !== token) {
              return;
            }
            stopTest();
            setTestError(microphoneError("not_readable"));
            void refreshDevices();
          },
          { once: true },
        );
      }

      const audioContext = new AudioContext();
      testContextRef.current = audioContext;
      await audioContext.resume();

      if (testTokenRef.current !== token) {
        stopTest();
        return;
      }

      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.65;

      // Keep the analyser pulling samples without routing the mic to speakers.
      const sink = audioContext.createGain();
      sink.gain.value = 0;

      source.connect(analyser);
      analyser.connect(sink);
      sink.connect(audioContext.destination);

      testSourceRef.current = source;
      testAnalyserRef.current = analyser;
      testSinkRef.current = sink;

      setPermission("granted");
      void refreshDevices();

      const buffer: Float32Array<ArrayBuffer> = new Float32Array(
        new ArrayBuffer(analyser.fftSize * Float32Array.BYTES_PER_ELEMENT),
      );
      let smoothed = 0;

      const render = () => {
        if (testTokenRef.current !== token) {
          return;
        }

        analyser.getFloatTimeDomainData(buffer);
        const target = normalizeRms(computeRms(buffer));
        smoothed =
          target > smoothed
            ? smoothed * 0.35 + target * 0.65
            : smoothed * 0.88;

        if (meterRef.current) {
          meterRef.current.style.transform = `scaleX(${smoothed.toFixed(3)})`;
        }

        animationRef.current = window.requestAnimationFrame(render);
      };

      animationRef.current = window.requestAnimationFrame(render);
    } catch (error) {
      if (testTokenRef.current !== token) {
        return;
      }

      stopTest();
      const mapped = mapMicrophoneError(error);
      setTestError(mapped);
      if (mapped.code === "permission_denied") {
        setPermission("denied");
      } else {
        void refreshDevices();
      }
    }
  }, [refreshDevices, stopTest]);

  useEffect(() => {
    let mounted = true;
    let status: PermissionStatus | null = null;
    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;

    queueMicrotask(() => {
      void refreshDevices();
    });

    if (!mediaDevices) {
      queueMicrotask(() => {
        if (mounted) {
          setPermission("unavailable");
        }
      });
      return () => {
        mounted = false;
        stopTest();
      };
    }

    const handleDeviceChange = () => {
      void refreshDevices();
    };
    mediaDevices.addEventListener("devicechange", handleDeviceChange);

    if (
      typeof navigator.permissions?.query === "function"
    ) {
      try {
        void navigator.permissions
          .query({ name: "microphone" as PermissionName })
          .then((result) => {
            if (!mounted) {
              return;
            }
            status = result;
            setPermission(mapPermissionState(result.state));
            result.onchange = () => {
              if (!mounted) {
                return;
              }
              setPermission(mapPermissionState(result.state));
              if (result.state === "granted") {
                void refreshDevices();
              }
            };
          })
          .catch(() => {
            if (mounted) {
              setPermission("unavailable");
            }
          });
      } catch {
        queueMicrotask(() => {
          if (mounted) {
            setPermission("unavailable");
          }
        });
      }
    } else {
      queueMicrotask(() => {
        if (mounted) {
          setPermission("unavailable");
        }
      });
    }

    return () => {
      mounted = false;
      mediaDevices.removeEventListener("devicechange", handleDeviceChange);
      if (status) {
        status.onchange = null;
      }
      stopTest();
    };
  }, [refreshDevices, stopTest]);

  const selectedOption =
    options.find((option) => option.id === selectedId) ??
    options[0] ??
    SYSTEM_DEFAULT;

  return {
    options,
    selectedId,
    selectedOption,
    permission,
    savedUnavailable,
    testing,
    testError,
    meterRef: meterRef as RefObject<HTMLDivElement | null>,
    selectDevice,
    startTest,
    stopTest,
    refreshDevices,
    notifyPermissionGranted,
    notifyPermissionDenied,
  };
}
