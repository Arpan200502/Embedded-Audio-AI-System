import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useBlocker,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import type { BlockerFunction } from "react-router-dom";
import { Button } from "./components/ui/UI";
import { Dialog } from "./components/ui/Dialog";
import { Recovery } from "./components/Recovery";
import RecordingHeader from "./components/recording/RecordingHeader";
import RecordingIsland from "./components/recording/RecordingIsland";
import RecordingNotice from "./components/recording/RecordingNotice";
import RecordingSetup from "./components/recording/RecordingSetup";
import LiveTranscript from "./components/recording/LiveTranscript";
import type {
  FinalizeStage,
  LiveTurn,
  RecordingError,
  RecordingStatus,
  SavedTranscript,
  ServerEvent,
} from "./components/recording/types";
import { useMicrophones } from "./hooks/useMicrophones";
import { getSystemStatus } from "./api/system";
import { renameMeeting } from "./api/meetings";
import { request, type Transcript } from "./api/transcripts";
import type { Meeting } from "./types/meeting";
import {
  checkMicrophoneSupport,
  mapMicrophoneError,
  microphoneConstraints,
  microphoneError,
} from "./utils/recording";
import { computeRms } from "./utils/audioLevel";
import "./components/recording/recording.css";

const SILENCE_RMS_THRESHOLD = 0.006;
const SILENCE_WARNING_AFTER_MS = 13_000;
const SILENCE_POLL_MS = 500;

type State = {
  status: RecordingStatus;
  turns: Record<number, LiveTurn>;
  duration: number;
  meetingId: string | null;
  previousTranscript: SavedTranscript | null;
  resumed: boolean;
  error: RecordingError | null;
  finalizeStage: FinalizeStage | null;
  microphoneLabel: string;
  silenceNotice: boolean;
  limitWarning: string | null;
  titleNotice: string | null;
};

type Action =
  | {
      type: "prepare";
      microphoneLabel: string;
      meetingId: string | null;
      previousTranscript: SavedTranscript | null;
      resumed: boolean;
    }
  | { type: "set_status"; status: RecordingStatus }
  | { type: "ready"; meetingId: string; duration: number }
  | { type: "turn"; turn: LiveTurn }
  | { type: "duration"; seconds: number }
  | {
      type: "error";
      status: "error" | "interrupted";
      error: RecordingError;
    }
  | { type: "clear_error" }
  | { type: "stopping" }
  | { type: "finalizing"; stage: FinalizeStage }
  | { type: "silence"; visible: boolean }
  | { type: "dismiss_silence" }
  | { type: "limit_warning"; message: string | null }
  | { type: "title_notice"; message: string | null }
  | { type: "reset" };

type ResumeAttempt =
  | { kind: "requested"; meetingId: string }
  | { kind: "recovery"; meetingId: string; transcript: SavedTranscript };

const initialState: State = {
  status: "idle",
  turns: {},
  duration: 0,
  meetingId: null,
  previousTranscript: null,
  resumed: false,
  error: null,
  finalizeStage: null,
  microphoneLabel: "Microphone",
  silenceNotice: false,
  limitWarning: null,
  titleNotice: null,
};

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case "prepare":
      return {
        ...initialState,
        status: "requesting_permission",
        meetingId: action.meetingId,
        previousTranscript: action.previousTranscript,
        resumed: action.resumed,
        microphoneLabel: action.microphoneLabel,
      };
    case "set_status":
      return { ...state, status: action.status };
    case "ready":
      return {
        ...state,
        status: "recording",
        meetingId: action.meetingId,
        duration: action.duration,
        error: null,
        finalizeStage: null,
      };
    case "turn":
      return {
        ...state,
        turns: { ...state.turns, [action.turn.id]: action.turn },
      };
    case "duration":
      return state.duration === action.seconds
        ? state
        : { ...state, duration: action.seconds };
    case "error":
      return {
        ...state,
        status: action.status,
        error: action.error,
        finalizeStage: action.status === "interrupted" ? null : state.finalizeStage,
        silenceNotice: false,
        limitWarning: action.status === "interrupted" ? null : state.limitWarning,
      };
    case "clear_error":
      return state.error ? { ...state, error: null } : state;
    case "stopping":
      return {
        ...state,
        status: "stopping",
        finalizeStage: "finishing",
        error: null,
        silenceNotice: false,
      };
    case "finalizing":
      return {
        ...state,
        status: "finalizing",
        finalizeStage: action.stage,
      };
    case "silence":
      return { ...state, silenceNotice: action.visible };
    case "dismiss_silence":
      return { ...state, silenceNotice: false };
    case "limit_warning":
      return { ...state, limitWarning: action.message };
    case "title_notice":
      return { ...state, titleNotice: action.message };
    case "reset":
      return { ...initialState };
  }
}

function isProtectedStatus(status: RecordingStatus): boolean {
  return (
    status === "requesting_permission" ||
    status === "connecting" ||
    status === "recording" ||
    status === "paused" ||
    status === "stopping" ||
    status === "finalizing"
  );
}

function leaveMessage(status: RecordingStatus): string {
  switch (status) {
    case "recording":
    case "paused":
      return "A live recording is in progress. Choose what you want to do before leaving.";
    case "stopping":
    case "finalizing":
      return "Your recording is still being saved. Leaving now may interrupt finalization.";
    default:
      return "We are preparing your recording. Leaving now will cancel this session.";
  }
}

function finalizingMessage(
  status: RecordingStatus,
  stage: FinalizeStage | null,
): string {
  if (status === "stopping") {
    return "Finishing recording…";
  }
  if (stage === "preparing") {
    return "Preparing meeting…";
  }
  if (stage === "saving") {
    return "Saving transcript…";
  }
  return "Finishing recording…";
}

function Recorder() {
  const [searchParams] = useSearchParams();
  const requestedResumeId = searchParams.get("resume");
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const microphones = useMicrophones();

  const [state, dispatch] = useReducer(reducer, initialState);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [displayTitle, setDisplayTitle] = useState("Live meeting");
  const [resumeTitle, setResumeTitle] = useState<string | null>(null);
  const [resumePending, setResumePending] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<AudioWorkletNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const mutedGainRef = useRef<GainNode | null>(null);
  const graphConnectedRef = useRef(false);
  const samplesSentRef = useRef(0);
  const sessionTokenRef = useRef(0);
  const resumeRequestTokenRef = useRef(0);
  const audioCleanedRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const stopSentRef = useRef(false);
  const statusRef = useRef<RecordingStatus>("idle");
  const meetingIdRef = useRef<string | null>(null);
  const allowNavigationRef = useRef(false);
  const protectedStatusRef = useRef(false);
  const pendingNavigationRef = useRef<string | null>(null);
  const lastAttemptRef = useRef<ResumeAttempt | null>(null);
  const limitWarnedRef = useRef<Set<number>>(new Set());
  const silenceStartedAtRef = useRef<number | null>(null);
  const silenceNoticeRef = useRef(false);
  const silenceDismissedRef = useRef(false);

  const systemStatusQuery = useQuery({
    queryKey: ["system-status"],
    queryFn: ({ signal }) => getSystemStatus(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const maxDurationMinutes =
    systemStatusQuery.data?.max_recording_duration_minutes;
  const maxDurationSeconds =
    typeof maxDurationMinutes === "number" && maxDurationMinutes > 0
      ? maxDurationMinutes * 60
      : null;

  const resetSilenceState = useCallback(() => {
    silenceStartedAtRef.current = null;
    silenceNoticeRef.current = false;
    silenceDismissedRef.current = false;
  }, []);

  const cleanupAudio = useCallback(() => {
    audioCleanedRef.current = true;

    try {
      sourceRef.current?.disconnect();
      processorRef.current?.disconnect();
      analyserRef.current?.disconnect();
      mutedGainRef.current?.disconnect();
    } catch {
      // A node can already be disconnected during teardown.
    }

    streamRef.current?.getTracks().forEach((track) => {
      track.stop();
    });

    const audioContext = audioContextRef.current;
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close().catch(() => undefined);
    }

    sourceRef.current = null;
    processorRef.current = null;
    analyserRef.current = null;
    mutedGainRef.current = null;
    streamRef.current = null;
    audioContextRef.current = null;
    graphConnectedRef.current = false;
    setAnalyser(null);
  }, []);

  const clearSession = useCallback(() => {
    sessionTokenRef.current += 1;
    resumeRequestTokenRef.current += 1;
    stopRequestedRef.current = false;
    stopSentRef.current = false;

    const ws = socketRef.current;
    socketRef.current = null;
    if (ws) {
      try {
        ws.close();
      } catch {
        // The socket may already be closed.
      }
    }

    resetSilenceState();
    cleanupAudio();
    pendingNavigationRef.current = null;
    meetingIdRef.current = null;
    allowNavigationRef.current = false;
    statusRef.current = "idle";
    protectedStatusRef.current = false;
    dispatch({ type: "reset" });
  }, [cleanupAudio, resetSilenceState]);

  const invalidateRecordingQueries = useCallback(
    async (meetingId: string | null) => {
      const tasks = [
        queryClient.invalidateQueries({ queryKey: ["meetings"] }),
        queryClient.invalidateQueries({ queryKey: ["meeting-recovery"] }),
      ];
      if (meetingId) {
        tasks.push(
          queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] }),
          queryClient.invalidateQueries({
            queryKey: ["transcript", meetingId],
          }),
          queryClient.invalidateQueries({ queryKey: ["insights", meetingId] }),
          queryClient.invalidateQueries({ queryKey: ["tasks", meetingId] }),
          queryClient.invalidateQueries({
            queryKey: ["task-suggestions", meetingId],
          }),
          queryClient.invalidateQueries({
            queryKey: ["analysis-status", meetingId],
          }),
          queryClient.invalidateQueries({ queryKey: ["speakers", meetingId] }),
          queryClient.invalidateQueries({ queryKey: ["task-stats"] }),
        );
      }
      await Promise.allSettled(tasks);
    },
    [queryClient],
  );

  const isCurrent = useCallback((token: number) => {
    return sessionTokenRef.current === token;
  }, []);

  const setStatus = useCallback((status: RecordingStatus) => {
    statusRef.current = status;
    protectedStatusRef.current = isProtectedStatus(status);
    dispatch({ type: "set_status", status });
  }, []);

  useEffect(() => {
    statusRef.current = state.status;
    protectedStatusRef.current = isProtectedStatus(state.status);
  }, [state.status]);

  const beginSession = useCallback(() => {
    sessionTokenRef.current += 1;
    const token = sessionTokenRef.current;

    stopRequestedRef.current = false;
    stopSentRef.current = false;

    const previousSocket = socketRef.current;
    socketRef.current = null;
    if (previousSocket) {
      try {
        previousSocket.close();
      } catch {
        // The socket may already be closed.
      }
    }

    resetSilenceState();
    cleanupAudio();
    pendingNavigationRef.current = null;
    allowNavigationRef.current = false;
    limitWarnedRef.current = new Set();
    samplesSentRef.current = 0;
    audioCleanedRef.current = false;
    graphConnectedRef.current = false;
    return token;
  }, [cleanupAudio, resetSilenceState]);

  const failSetup = useCallback(
    (token: number, error: RecordingError) => {
      if (!isCurrent(token)) {
        return;
      }

      sessionTokenRef.current += 1;
      stopRequestedRef.current = false;

      const ws = socketRef.current;
      socketRef.current = null;
      if (ws) {
        try {
          ws.close();
        } catch {
          // The socket may already be closed.
        }
      }

      cleanupAudio();
      statusRef.current = "error";
      protectedStatusRef.current = false;
      dispatch({ type: "error", status: "error", error });
      void invalidateRecordingQueries(meetingIdRef.current);
    },
    [cleanupAudio, invalidateRecordingQueries, isCurrent],
  );

  const interruptActive = useCallback(
    (error: RecordingError) => {
      sessionTokenRef.current += 1;
      stopRequestedRef.current = false;

      const ws = socketRef.current;
      socketRef.current = null;
      if (ws) {
        try {
          ws.close(4001, "Recording interrupted");
        } catch {
          // The socket may already be closed.
        }
      }

      resetSilenceState();
      cleanupAudio();
      statusRef.current = "interrupted";
      protectedStatusRef.current = false;
      dispatch({ type: "error", status: "interrupted", error });
      void invalidateRecordingQueries(meetingIdRef.current);
    },
    [cleanupAudio, invalidateRecordingQueries, resetSilenceState],
  );

  const sendStopAndCleanup = useCallback(() => {
    const ws = socketRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && !stopSentRef.current) {
      ws.send("STOP");
      stopSentRef.current = true;
    }

    resetSilenceState();
    cleanupAudio();
    statusRef.current = "finalizing";
    protectedStatusRef.current = true;
    dispatch({ type: "finalizing", stage: "saving" });
  }, [cleanupAudio, resetSilenceState]);

  const completeFinalization = useCallback(
    (token: number, meetingId: string) => {
      if (!isCurrent(token)) {
        return;
      }

      statusRef.current = "finalizing";
      protectedStatusRef.current = true;
      dispatch({ type: "finalizing", stage: "preparing" });

      void invalidateRecordingQueries(meetingId);

      allowNavigationRef.current = true;
      protectedStatusRef.current = false;

      const target = pendingNavigationRef.current;
      pendingNavigationRef.current = null;

      if (target) {
        navigate(target, { replace: true });
      } else {
        navigate(`/meetings/${encodeURIComponent(meetingId)}`, {
          replace: true,
        });
      }
    },
    [invalidateRecordingQueries, isCurrent, navigate],
  );

  const handleWorkletMessage = useCallback(
    (token: number, event: MessageEvent) => {
      if (!isCurrent(token)) {
        return;
      }

      if (event.data === "flushed") {
        if (stopSentRef.current) {
          return;
        }
        const ws = socketRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN) {
          return;
        }
        sendStopAndCleanup();
        return;
      }

      const ws = socketRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN || stopSentRef.current) {
        return;
      }

      const chunk = event.data as ArrayBuffer;
      ws.send(chunk);

      const previousSeconds = Math.floor(samplesSentRef.current / 16000);
      samplesSentRef.current += chunk.byteLength / 2;
      const currentSeconds = Math.floor(samplesSentRef.current / 16000);

      if (currentSeconds !== previousSeconds) {
        dispatch({ type: "duration", seconds: currentSeconds });
      }
    },
    [isCurrent, sendStopAndCleanup],
  );

  const handleTrackEnded = useCallback(
    (token: number) => {
      if (!isCurrent(token)) {
        return;
      }

      const currentStatus = statusRef.current;
      if (
        audioCleanedRef.current ||
        stopRequestedRef.current ||
        (currentStatus !== "recording" &&
          currentStatus !== "paused" &&
          currentStatus !== "connecting" &&
          currentStatus !== "requesting_permission")
      ) {
        return;
      }

      const mapped = microphoneError("not_readable");
      void microphones.refreshDevices();

      if (
        currentStatus === "connecting" ||
        currentStatus === "requesting_permission"
      ) {
        failSetup(token, {
          kind: "microphone",
          title: "Microphone disconnected",
          message:
            "Your microphone stopped responding before the recording started. Check the device and try again.",
          microphoneCode: mapped.code,
        });
        return;
      }

      interruptActive({
        kind: "microphone",
        title: "Microphone disconnected",
        message:
          "Your microphone stopped responding. The recording was interrupted and your saved transcript is preserved.",
        microphoneCode: mapped.code,
      });
    },
    [failSetup, interruptActive, isCurrent, microphones],
  );

  const connectAndRecord = useCallback(
    async (token: number, deviceId: string, titleToPersist: string | null) => {
      const supportError = checkMicrophoneSupport();
      if (supportError) {
        failSetup(token, {
          kind: "microphone",
          title: supportError.title,
          message: supportError.message,
          microphoneCode: supportError.code,
        });
        return;
      }

      let streamAcquired = false;

      try {
        const audioContext = new AudioContext({ sampleRate: 16000 });
        audioContextRef.current = audioContext;
        await audioContext.resume();

        if (!isCurrent(token)) {
          if (audioContext.state !== "closed") {
            void audioContext.close().catch(() => undefined);
          }
          return;
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          audio: microphoneConstraints(deviceId),
        });

        if (!isCurrent(token)) {
          stream.getTracks().forEach((track) => {
            track.stop();
          });
          if (audioContext.state !== "closed") {
            void audioContext.close().catch(() => undefined);
          }
          return;
        }

        streamAcquired = true;
        streamRef.current = stream;
        microphones.notifyPermissionGranted();

        stream.getAudioTracks().forEach((track) => {
          track.addEventListener(
            "ended",
            () => {
              handleTrackEnded(token);
            },
            { once: true },
          );
        });

        await audioContext.audioWorklet.addModule("/pcm-processor.js");
        if (!isCurrent(token)) {
          cleanupAudio();
          return;
        }

        const source = audioContext.createMediaStreamSource(stream);
        const worklet = new AudioWorkletNode(audioContext, "pcm-processor");
        const analyserNode = audioContext.createAnalyser();
        analyserNode.fftSize = 512;
        analyserNode.smoothingTimeConstant = 0.65;

        const muted = audioContext.createGain();
        muted.gain.value = 0;

        sourceRef.current = source;
        processorRef.current = worklet;
        analyserRef.current = analyserNode;
        mutedGainRef.current = muted;

        worklet.port.onmessage = (event: MessageEvent) => {
          handleWorkletMessage(token, event);
        };

        const url = new URL("/ws/live", window.location.href);
        url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
        if (meetingIdRef.current) {
          url.searchParams.set("meeting_id", meetingIdRef.current);
        }

        setStatus("connecting");
        const ws = new WebSocket(url);
        socketRef.current = ws;

        ws.onmessage = (event) => {
          if (!isCurrent(token)) {
            return;
          }

          let message: ServerEvent;
          try {
            message = JSON.parse(String(event.data)) as ServerEvent;
          } catch {
            return;
          }

          if (message.type === "ready") {
            meetingIdRef.current = message.meeting_id;
            samplesSentRef.current = Math.round(message.offset_ms * 16);

            if (
              !graphConnectedRef.current &&
              sourceRef.current &&
              processorRef.current &&
              analyserRef.current &&
              mutedGainRef.current &&
              audioContextRef.current
            ) {
              sourceRef.current.connect(processorRef.current);
              sourceRef.current.connect(analyserRef.current);
              processorRef.current.connect(mutedGainRef.current);
              analyserRef.current.connect(mutedGainRef.current);
              mutedGainRef.current.connect(audioContextRef.current.destination);
              graphConnectedRef.current = true;
            }

            setAnalyser(analyserRef.current);
            statusRef.current = "recording";
            protectedStatusRef.current = true;
            dispatch({
              type: "ready",
              meetingId: message.meeting_id,
              duration: Math.floor(message.offset_ms / 1000),
            });

            if (titleToPersist) {
              const safeTitle = titleToPersist.slice(0, 150);
              void renameMeeting(message.meeting_id, safeTitle)
                .then((meeting) => {
                  if (!isCurrent(token)) {
                    return;
                  }
                  const savedTitle = meeting.title?.trim() || safeTitle;
                  setDisplayTitle(savedTitle);
                  dispatch({ type: "title_notice", message: null });
                  void queryClient.invalidateQueries({
                    queryKey: ["meetings"],
                  });
                  void queryClient.invalidateQueries({
                    queryKey: ["meeting", message.meeting_id],
                  });
                })
                .catch(() => {
                  if (!isCurrent(token)) {
                    return;
                  }
                  dispatch({
                    type: "title_notice",
                    message:
                      "Could not save the meeting title. You can rename it during or after the recording.",
                  });
                });
            }
            return;
          }

          if (message.type === "saved" && stopSentRef.current && message.meeting_id === meetingIdRef.current) {
            completeFinalization(token, message.meeting_id);
            return;
          }

          if (message.type === "turn") {
            dispatch({ type: "turn", turn: message });
          }
        };

        ws.onclose = (event) => {
          if (!isCurrent(token)) {
            return;
          }

          const meetingId = meetingIdRef.current;
          const wasStop = stopRequestedRef.current;
          const previousStatus = statusRef.current;

          cleanupAudio();
          socketRef.current = null;

          if (wasStop) {
            if (protectedStatusRef.current) {
              sessionTokenRef.current += 1;
              stopRequestedRef.current = false;
              statusRef.current = "interrupted";
              protectedStatusRef.current = false;
              dispatch({
                type: "error",
                status: "interrupted",
                error: {
                  kind: "finalization",
                  title: "Could not finish saving the recording",
                  message:
                    "The connection closed before the transcript finished saving. Your recording may still be recoverable.",
                },
              });
              void invalidateRecordingQueries(meetingId);
            }
            return;
          }

          if (
            previousStatus === "connecting" ||
            previousStatus === "requesting_permission"
          ) {
            sessionTokenRef.current += 1;
            statusRef.current = "error";
            protectedStatusRef.current = false;
            const reason = event.reason.trim();
            dispatch({
              type: "error",
              status: "error",
              error: {
                kind: "connection",
                title: "Could not connect to live transcription",
                message: reason
                  ? `We could not start live transcription. ${reason}`
                  : "We could not start live transcription. Check that the backend is running and try again.",
              },
            });
            void invalidateRecordingQueries(meetingId);
            return;
          }

          if (
            previousStatus === "recording" ||
            previousStatus === "paused"
          ) {
            sessionTokenRef.current += 1;
            stopRequestedRef.current = false;
            statusRef.current = "interrupted";
            protectedStatusRef.current = false;
            dispatch({
              type: "error",
              status: "interrupted",
              error: {
                kind: "connection",
                title: "Live recording interrupted",
                message:
                  "The connection to live transcription ended unexpectedly. Your recording and finalized transcript are preserved.",
              },
            });
            void invalidateRecordingQueries(meetingId);
          }
        };
      } catch (error) {
        const mapped = mapMicrophoneError(error);
        if (mapped.code === "permission_denied") {
          microphones.notifyPermissionDenied();
        } else {
          void microphones.refreshDevices();
        }

        failSetup(token, streamAcquired
          ? {
              kind: "generic",
              title: "Could not start audio capture",
              message:
                "The microphone opened, but audio processing could not start. Try again or choose another microphone.",
            }
          : {
              kind: "microphone",
              title: mapped.title,
              message: mapped.message,
              microphoneCode: mapped.code,
            });
      }
    },
    [
      cleanupAudio,
      completeFinalization,
      failSetup,
      handleTrackEnded,
      handleWorkletMessage,
      invalidateRecordingQueries,
      isCurrent,
      microphones,
      queryClient,
      setStatus,
    ],
  );

  const startSessionWithData = useCallback(
    (
      meetingId: string | null,
      previousTranscript: SavedTranscript | null,
      resumed: boolean,
      titleForDisplay: string | null,
      titleToPersist: string | null,
    ) => {
      if (isProtectedStatus(statusRef.current)) {
        return;
      }

      microphones.stopTest();
      setResumePending(false);
      setResumeTitle(resumed ? titleForDisplay : null);
      setDisplayTitle(titleForDisplay ?? "Live meeting");

      const token = beginSession();
      meetingIdRef.current = meetingId;
      statusRef.current = "requesting_permission";
      protectedStatusRef.current = true;
      dispatch({
        type: "prepare",
        microphoneLabel: microphones.selectedOption.label,
        meetingId,
        previousTranscript,
        resumed,
      });

      if (resumed && meetingId && !titleForDisplay) {
        void request<Meeting>(encodeURIComponent(meetingId))
          .then((meeting) => {
            if (!isCurrent(token)) {
              return;
            }
            const fetched = meeting.title?.trim();
            if (fetched) {
              setResumeTitle(fetched);
              setDisplayTitle(fetched);
            }
          })
          .catch(() => undefined);
      }

      void connectAndRecord(token, microphones.selectedId, titleToPersist);
    },
    [
      beginSession,
      connectAndRecord,
      isCurrent,
      microphones,
    ],
  );

  const resumeRequestedMeeting = useCallback(
    async (meetingId?: string) => {
      const targetId = meetingId ?? requestedResumeId;
      if (!targetId || resumePending) {
        return;
      }

      resumeRequestTokenRef.current += 1;
      const requestToken = resumeRequestTokenRef.current;
      lastAttemptRef.current = { kind: "requested", meetingId: targetId };
      setResumePending(true);
      dispatch({ type: "clear_error" });

      try {
        const [transcript, meeting] = await Promise.all([
          request<Transcript>(
            `${encodeURIComponent(targetId)}/transcript`,
          ),
          request<Meeting>(encodeURIComponent(targetId)).catch(() => null),
        ]);

        if (resumeRequestTokenRef.current !== requestToken) {
          return;
        }

        const title = meeting?.title?.trim() || null;
        setResumeTitle(title);
        const saved: SavedTranscript = {
          text: transcript.text,
          segments: transcript.segments.map((segment) => ({
            id: segment.id,
            label: segment.label,
            confirmed: segment.confirmed,
            start: segment.start,
            end: segment.end,
            has_timing: segment.has_timing,
            speaker: segment.speaker,
            text: segment.text,
          })),
        };

        startSessionWithData(
          targetId,
          saved,
          true,
          title,
          null,
        );
      } catch (error) {
        if (resumeRequestTokenRef.current !== requestToken) {
          return;
        }
        statusRef.current = "error";
        protectedStatusRef.current = false;
        dispatch({
          type: "error",
          status: "error",
          error: {
            kind: "generic",
            title: "Could not load saved recording",
            message:
              error instanceof Error
                ? error.message
                : "Could not load the saved recording.",
          },
        });
      } finally {
        if (resumeRequestTokenRef.current === requestToken) {
          setResumePending(false);
        }
      }
    },
    [requestedResumeId, resumePending, startSessionWithData],
  );

  const handleStart = useCallback(() => {
    if (isProtectedStatus(statusRef.current)) {
      return;
    }
    resumeRequestTokenRef.current += 1;
    lastAttemptRef.current = null;
    const trimmed = draftTitle.trim();
    startSessionWithData(
      null,
      null,
      false,
      trimmed || null,
      trimmed || null,
    );
  }, [draftTitle, startSessionWithData]);

  const handleRecoveryResume = useCallback(
    (id: string, transcript: SavedTranscript) => {
      if (resumePending || isProtectedStatus(statusRef.current)) {
        return;
      }
      resumeRequestTokenRef.current += 1;
      setResumeTitle(null);
      lastAttemptRef.current = {
        kind: "recovery",
        meetingId: id,
        transcript,
      };
      startSessionWithData(id, transcript, true, null, null);
    },
    [resumePending, startSessionWithData],
  );

  const handleResumeRetry = useCallback(() => {
    if (resumePending) {
      return;
    }

    const attempt = lastAttemptRef.current;
    if (attempt?.kind === "recovery") {
      resumeRequestTokenRef.current += 1;
      startSessionWithData(
        attempt.meetingId,
        attempt.transcript,
        true,
        resumeTitle,
        null,
      );
      return;
    }

    const targetId =
      attempt?.kind === "requested" ? attempt.meetingId : requestedResumeId;
    if (targetId) {
      void resumeRequestedMeeting(targetId);
      return;
    }

    if (state.resumed && state.meetingId && state.previousTranscript) {
      resumeRequestTokenRef.current += 1;
      startSessionWithData(
        state.meetingId,
        state.previousTranscript,
        true,
        resumeTitle,
        null,
      );
    }
  }, [
    requestedResumeId,
    resumePending,
    resumeRequestedMeeting,
    resumeTitle,
    startSessionWithData,
    state.meetingId,
    state.previousTranscript,
    state.resumed,
  ]);

  const pauseRecording = useCallback(() => {
    if (statusRef.current !== "recording") {
      return;
    }

    processorRef.current?.port.postMessage("pause");
    streamRef.current?.getAudioTracks().forEach((track) => {
      track.enabled = false;
    });
    resetSilenceState();
    dispatch({ type: "silence", visible: false });
    setStatus("paused");
  }, [resetSilenceState, setStatus]);

  const resumeRecording = useCallback(() => {
    if (statusRef.current !== "paused") {
      return;
    }

    const ws = socketRef.current;
    const track = streamRef.current?.getAudioTracks()[0];

    if (!ws || ws.readyState !== WebSocket.OPEN || !processorRef.current) {
      interruptActive({
        kind: "connection",
        title: "Recording connection interrupted",
        message:
          "The recording connection is no longer available. Your recording and finalized transcript are preserved.",
      });
      return;
    }

    if (!track || track.readyState === "ended") {
      interruptActive({
        kind: "microphone",
        title: "Microphone disconnected",
        message:
          "Your microphone is no longer available. The recording was interrupted and your saved transcript is preserved.",
        microphoneCode: "not_readable",
      });
      return;
    }

    streamRef.current?.getAudioTracks().forEach((audioTrack) => {
      audioTrack.enabled = true;
    });
    processorRef.current.port.postMessage("resume");
    setStatus("recording");
  }, [interruptActive, setStatus]);

  const stopRecording = useCallback(() => {
    const currentStatus = statusRef.current;
    if (
      (currentStatus !== "recording" && currentStatus !== "paused") ||
      stopRequestedRef.current
    ) {
      return;
    }

    stopRequestedRef.current = true;
    resetSilenceState();
    dispatch({ type: "silence", visible: false });
    statusRef.current = "stopping";
    protectedStatusRef.current = true;
    dispatch({ type: "stopping" });

    if (!processorRef.current) {
      sendStopAndCleanup();
      return;
    }

    processorRef.current.port.postMessage("flush");
  }, [resetSilenceState, sendStopAndCleanup]);

  useEffect(() => {
    if (state.status !== "stopping" && state.finalizeStage !== "saving") {
      return;
    }
    const waitingForFlush = state.status === "stopping";
    const timeout = window.setTimeout(() => {
      if (waitingForFlush && statusRef.current === "stopping" &&
          socketRef.current?.readyState === WebSocket.OPEN) {
        sendStopAndCleanup();
        return;
      }
      if (protectedStatusRef.current) {
        interruptActive({
          kind: "finalization",
          title: "Could not confirm the recording was saved",
          message: "Check Meetings for the saved recording or an interrupted session you can recover.",
        });
      }
    }, waitingForFlush ? 1500 : 45000);
    return () => window.clearTimeout(timeout);
  }, [interruptActive, sendStopAndCleanup, state.finalizeStage, state.status]);

  const handleSelectMicrophone = useCallback(
    (id: string) => {
      microphones.selectDevice(id);
      if (state.error?.kind === "microphone") {
        dispatch({ type: "clear_error" });
      }
    },
    [microphones, state.error],
  );

  const handleRename = useCallback(
    async (nextTitle: string): Promise<boolean> => {
      const meetingId = state.meetingId ?? meetingIdRef.current;
      if (!meetingId) {
        return false;
      }

      try {
        const meeting = await renameMeeting(meetingId, nextTitle);
        setDisplayTitle(meeting.title?.trim() || nextTitle);
        dispatch({ type: "title_notice", message: null });
        void queryClient.invalidateQueries({ queryKey: ["meetings"] });
        void queryClient.invalidateQueries({
          queryKey: ["meeting", meetingId],
        });
        return true;
      } catch {
        dispatch({
          type: "title_notice",
          message:
            "Could not save the meeting title. Check your connection and try again.",
        });
        return false;
      }
    },
    [queryClient, state.meetingId],
  );

  const recoverInterrupted = useCallback(() => {
    const id = state.meetingId ?? meetingIdRef.current;
    if (!id) {
      return;
    }

    clearSession();
    setResumeTitle(null);
    setDraftTitle("");
    setDisplayTitle("Live meeting");
    lastAttemptRef.current = null;
    navigate(`/record?resume=${encodeURIComponent(id)}`, {
      replace: true,
    });
  }, [clearSession, navigate, state.meetingId]);

  const handleBackToMeetings = useCallback(() => {
    clearSession();
    navigate("/");
  }, [clearSession, navigate]);

  const handleCancelResume = useCallback(() => {
    microphones.stopTest();
    clearSession();
    setResumeTitle(null);
    setDraftTitle("");
    setDisplayTitle("Live meeting");
    lastAttemptRef.current = null;
    navigate("/record", { replace: true });
  }, [clearSession, microphones, navigate]);

  const handleBack = useCallback(() => {
    microphones.stopTest();
    clearSession();
    navigate("/");
  }, [clearSession, microphones, navigate]);

  const handleOpenUpload = useCallback(() => {
    microphones.stopTest();
    clearSession();
    navigate("/?view=uploads");
  }, [clearSession, microphones, navigate]);

  const shouldBlock = useCallback<BlockerFunction>(
    ({ currentLocation, nextLocation }) => {
      if (allowNavigationRef.current || !protectedStatusRef.current) {
        return false;
      }
      if (
        currentLocation.pathname === nextLocation.pathname &&
        currentLocation.search === nextLocation.search &&
        currentLocation.hash === nextLocation.hash
      ) {
        return false;
      }
      return true;
    },
    [],
  );
  const blocker = useBlocker(shouldBlock);

  const handleStay = useCallback(() => {
    if (blocker.state === "blocked") {
      blocker.reset();
    }
  }, [blocker]);

  const abandonActiveSession = useCallback(() => {
    const meetingId = meetingIdRef.current;
    clearSession();
    void invalidateRecordingQueries(meetingId);
  }, [clearSession, invalidateRecordingQueries]);

  const handleStopAndLeave = useCallback(() => {
    if (blocker.state !== "blocked") {
      return;
    }

    pendingNavigationRef.current = `${blocker.location.pathname}${blocker.location.search}${blocker.location.hash}`;
    blocker.reset();
    stopRecording();
  }, [blocker, stopRecording]);

  const handleAbandonAndLeave = useCallback(() => {
    if (blocker.state !== "blocked") {
      return;
    }

    const proceed = blocker.proceed;
    abandonActiveSession();
    allowNavigationRef.current = true;
    proceed();
  }, [abandonActiveSession, blocker]);

  const dismissSilence = useCallback(() => {
    silenceDismissedRef.current = true;
    silenceStartedAtRef.current = null;
    silenceNoticeRef.current = false;
    dispatch({ type: "dismiss_silence" });
  }, []);

  useEffect(() => {
    if (blocker.state === "blocked" && !isProtectedStatus(state.status)) {
      blocker.reset();
    }
  }, [blocker, state.status]);

  useEffect(() => {
    if (!isProtectedStatus(state.status)) {
      return;
    }

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [state.status]);

  useEffect(() => {
    if (!maxDurationSeconds) {
      return;
    }
    if (state.status !== "recording" && state.status !== "paused") {
      return;
    }

    const remaining = maxDurationSeconds - state.duration;
    const thresholds = [300, 60, 0].filter(
      (threshold) => threshold < maxDurationSeconds,
    );
    const threshold = thresholds.find((value) => remaining <= value);
    if (threshold === undefined || limitWarnedRef.current.has(threshold)) {
      return;
    }

    limitWarnedRef.current.add(threshold);
    const message =
      remaining <= 0
        ? "Recording limit reached. Stop the recording to save it."
        : `${Math.ceil(remaining / 60)} minute${Math.ceil(remaining / 60) === 1 ? "" : "s"} of recording time remaining.`;
    dispatch({ type: "limit_warning", message });
  }, [maxDurationSeconds, state.duration, state.status]);

  useEffect(() => {
    if (state.status !== "recording") {
      silenceStartedAtRef.current = null;
      return;
    }

    const currentAnalyser = analyserRef.current;
    if (!currentAnalyser) {
      return;
    }

    const buffer: Float32Array<ArrayBuffer> = new Float32Array(
      new ArrayBuffer(
        currentAnalyser.fftSize * Float32Array.BYTES_PER_ELEMENT,
      ),
    );

    const timer = window.setInterval(() => {
      if (
        statusRef.current !== "recording" ||
        analyserRef.current !== currentAnalyser
      ) {
        return;
      }

      currentAnalyser.getFloatTimeDomainData(buffer);
      const rms = computeRms(buffer);

      if (rms > SILENCE_RMS_THRESHOLD) {
        silenceStartedAtRef.current = null;
        if (silenceNoticeRef.current) {
          silenceNoticeRef.current = false;
          dispatch({ type: "silence", visible: false });
        }
        if (silenceDismissedRef.current) {
          silenceDismissedRef.current = false;
        }
        return;
      }

      if (silenceDismissedRef.current || silenceNoticeRef.current) {
        silenceStartedAtRef.current = null;
        return;
      }

      if (silenceStartedAtRef.current === null) {
        silenceStartedAtRef.current = Date.now();
        return;
      }

      if (
        Date.now() - silenceStartedAtRef.current >=
        SILENCE_WARNING_AFTER_MS
      ) {
        silenceNoticeRef.current = true;
        dispatch({ type: "silence", visible: true });
      }
    }, SILENCE_POLL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, [state.status]);

  useEffect(() => {
    return () => {
      sessionTokenRef.current += 1;
      resumeRequestTokenRef.current += 1;
      const ws = socketRef.current;
      socketRef.current = null;
      if (ws) {
        try {
          ws.close();
        } catch {
          // The socket may already be closed.
        }
      }
      cleanupAudio();
    };
  }, [cleanupAudio]);

  const setupVisible = state.status === "idle" || state.status === "error";
  const resumeMode =
    Boolean(requestedResumeId) ||
    (state.status === "error" && state.resumed);
  const canRename =
    Boolean(state.meetingId) &&
    (state.status === "recording" || state.status === "paused");
  const canStopAndLeave =
    state.status === "recording" || state.status === "paused";
  const canRecoverLater =
    Boolean(state.meetingId) &&
    (state.status === "recording" ||
      state.status === "paused" ||
      state.status === "stopping" ||
      state.status === "finalizing");
  const canDirectLeave =
    state.status === "connecting" || state.status === "requesting_permission";
  const leaveNote =
    canStopAndLeave && canRecoverLater
      ? "Stop and leave finishes saving first. “Leave and recover later” keeps the meeting recoverable as an interrupted recording."
      : canRecoverLater
        ? "Leaving now keeps the meeting recoverable as an interrupted recording."
        : canDirectLeave
          ? "No audio has been sent yet. This setup session will be canceled."
          : null;

  return (
    <main className="vox-rec-page">
      {setupVisible ? (
        <RecordingSetup
          microphones={microphones}
          resumeMode={resumeMode}
          resumePending={resumePending}
          resumeTitle={resumeTitle}
          title={draftTitle}
          onTitleChange={setDraftTitle}
          error={state.error}
          maxDurationMinutes={maxDurationMinutes}
          recovery={
            <Recovery onResume={handleRecoveryResume} />
          }
          onStart={handleStart}
          onResume={handleResumeRetry}
          onSelectMicrophone={handleSelectMicrophone}
          onCancelResume={handleCancelResume}
          onBack={handleBack}
          onOpenUpload={handleOpenUpload}
        />
      ) : (
        <section
          className="vox-rec-workspace"
          aria-label="Live recording workspace"
        >
          <RecordingHeader
            title={displayTitle}
            status={state.status}
            finalizeStage={state.finalizeStage}
            duration={state.duration}
            canRename={canRename}
            onRename={handleRename}
          />

          <div className="vox-rec-notices">
            {state.status === "interrupted" && state.error && (
              <RecordingNotice
                tone="error"
                title={state.error.title}
                message={state.error.message}
                action={
                  <>
                    {state.meetingId && (
                      <Button
                        variant="secondary"
                        size="small"
                        onClick={recoverInterrupted}
                      >
                        Recover recording
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={handleBackToMeetings}
                    >
                      Back to meetings
                    </Button>
                  </>
                }
              />
            )}

            {state.silenceNotice && (
              <RecordingNotice
                tone="warning"
                message="Very low microphone input. Check your microphone."
                onDismiss={dismissSilence}
              />
            )}

            {state.limitWarning && (
              <RecordingNotice
                tone="warning"
                message={state.limitWarning}
                onDismiss={() =>
                  dispatch({ type: "limit_warning", message: null })
                }
              />
            )}

            {state.titleNotice && (
              <RecordingNotice
                tone="warning"
                message={state.titleNotice}
                onDismiss={() =>
                  dispatch({ type: "title_notice", message: null })
                }
              />
            )}

            {(state.status === "stopping" ||
              state.status === "finalizing") && (
              <div className="vox-rec-finalizing">
                <RecordingNotice
                  tone="info"
                  message={finalizingMessage(
                    state.status,
                    state.finalizeStage,
                  )}
                />
              </div>
            )}
          </div>

          <LiveTranscript
            previous={state.previousTranscript}
            turns={Object.values(state.turns)}
            resumed={state.resumed}
            status={state.status}
          />

          <RecordingIsland
            microphoneLabel={state.microphoneLabel}
            analyser={analyser}
            status={state.status}
            onPause={pauseRecording}
            onResume={resumeRecording}
            onStop={stopRecording}
          />
        </section>
      )}

      {blocker.state === "blocked" && (
        <Dialog
          open
          title="Leave this recording?"
          onClose={handleStay}
          role="alertdialog"
          hideClose
          className="vox-leave-dialog"
        >
          <p className="vox-leave-dialog-message">
            {leaveMessage(state.status)}
          </p>
          {leaveNote && (
            <p className="vox-leave-dialog-note">{leaveNote}</p>
          )}
          <div className="vox-leave-dialog-actions">
            <Button
              variant="secondary"
              size="small"
              onClick={handleStay}
            >
              {canStopAndLeave ? "Continue recording" : "Stay"}
            </Button>
            {canStopAndLeave && (
              <Button
                variant="secondary"
                size="small"
                onClick={handleStopAndLeave}
              >
                Stop and leave
              </Button>
            )}
            {canRecoverLater && (
              <Button
                variant="secondary"
                size="small"
                onClick={handleAbandonAndLeave}
              >
                Leave and recover later
              </Button>
            )}
            {canDirectLeave && (
              <Button
                variant="primary"
                size="small"
                onClick={handleAbandonAndLeave}
              >
                Leave recording
              </Button>
            )}
          </div>
        </Dialog>
      )}
    </main>
  );
}

export default Recorder;
