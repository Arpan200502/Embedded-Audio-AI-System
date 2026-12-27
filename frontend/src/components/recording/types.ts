export type RecordingStatus =
  | "idle"
  | "requesting_permission"
  | "connecting"
  | "recording"
  | "paused"
  | "stopping"
  | "finalizing"
  | "interrupted"
  | "error";

export type FinalizeStage = "finishing" | "saving" | "preparing";

export type LiveTurn = {
  type: "turn";
  id: number;
  speaker: string | null;
  text: string;
  final: boolean;
};

export type SavedTranscriptSegment = {
  id: string;
  label?: string | null;
  confirmed?: boolean;
  start?: number;
  end?: number;
  has_timing?: boolean;
  speaker: string | null;
  text: string;
};

export type SavedTranscript = {
  text: string;
  segments: SavedTranscriptSegment[];
};

export type ReadyEvent = {
  type: "ready";
  meeting_id: string;
  session_id: string;
  offset_ms: number;
  turn_offset: number;
};

export type ServerEvent = LiveTurn | ReadyEvent | { type: "saved"; meeting_id: string };

export type MicrophoneErrorCode =
  | "permission_denied"
  | "not_found"
  | "not_readable"
  | "overconstrained"
  | "unsupported"
  | "unknown";

export type MicrophoneError = {
  code: MicrophoneErrorCode;
  title: string;
  message: string;
};

export type RecordingErrorKind =
  | "microphone"
  | "connection"
  | "finalization"
  | "title"
  | "generic";

export type RecordingError = {
  kind: RecordingErrorKind;
  title: string;
  message: string;
  microphoneCode?: MicrophoneErrorCode;
};

export type MicrophonePermissionState =
  | "checking"
  | "granted"
  | "denied"
  | "prompt"
  | "unavailable";

export type MicrophoneOption = {
  id: string;
  label: string;
  isDefault: boolean;
  isFallback: boolean;
};
