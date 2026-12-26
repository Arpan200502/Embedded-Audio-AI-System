import type {
  MicrophoneError,
  MicrophoneErrorCode,
} from "../components/recording/types";

export function formatRecordingTime(seconds: number): string {
  const safeSeconds = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safeSeconds / 3600);
  const minutes = Math.floor((safeSeconds % 3600) / 60);
  const remainingSeconds = safeSeconds % 60;
  const base = [
    String(minutes).padStart(2, "0"),
    String(remainingSeconds).padStart(2, "0"),
  ].join(":");

  return hours > 0
    ? `${String(hours).padStart(2, "0")}:${base}`
    : base;
}

const microphoneMessages: Record<
  MicrophoneErrorCode,
  { title: string; message: string }
> = {
  permission_denied: {
    title: "Microphone access is blocked",
    message:
      "Allow microphone access in your browser's site settings, then try again.",
  },
  not_found: {
    title: "No microphone found",
    message:
      "Connect a microphone and refresh the device list, or upload an audio file instead.",
  },
  not_readable: {
    title: "Microphone is unavailable",
    message:
      "Another app may be using your microphone. Close it, reconnect the device, and try again.",
  },
  overconstrained: {
    title: "That microphone could not be opened",
    message:
      "Choose a different microphone, or switch back to the system default.",
  },
  unsupported: {
    title: "Microphone unavailable in this browser",
    message:
      "Open Vox in a current browser over HTTPS or localhost to record from a microphone.",
  },
  unknown: {
    title: "Could not start the microphone",
    message:
      "Check that your microphone is connected and allowed, then try again.",
  },
};

export function microphoneError(
  code: MicrophoneErrorCode,
): MicrophoneError {
  return { code, ...microphoneMessages[code] };
}

export function mapMicrophoneError(error: unknown): MicrophoneError {
  const name =
    error instanceof DOMException || error instanceof Error
      ? error.name
      : "";

  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return microphoneError("permission_denied");
    case "NotFoundError":
    case "DevicesNotFoundError":
      return microphoneError("not_found");
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return microphoneError("not_readable");
    case "OverconstrainedError":
    case "ConstraintNotSatisfiedError":
    case "TypeError":
      return microphoneError("overconstrained");
    default:
      return microphoneError("unknown");
  }
}

export function checkMicrophoneSupport(): MicrophoneError | null {
  const insecure =
    typeof window !== "undefined" && window.isSecureContext === false;
  const mediaDevices =
    typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;

  if (
    insecure ||
    !mediaDevices ||
    typeof mediaDevices.getUserMedia !== "function" ||
    typeof mediaDevices.enumerateDevices !== "function"
  ) {
    return microphoneError("unsupported");
  }

  return null;
}

export function microphoneConstraints(
  deviceId: string,
): MediaTrackConstraints {
  const base: MediaTrackConstraints = {
    channelCount: 1,
    echoCancellation: true,
    noiseSuppression: true,
  };

  if (!deviceId) {
    return base;
  }

  return {
    ...base,
    deviceId: { exact: deviceId },
  };
}
