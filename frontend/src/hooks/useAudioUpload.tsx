import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  getMeeting,
  getTranscript,
  isUploadAbortedError,
  retryTranscription as retryTranscriptionRequest,
  transcribeMeeting,
  uploadAudioFile,
} from "../api/audio";
import type { AudioUploadMetadata, UploadProgress } from "../api/audio";
import { getSystemStatus } from "../api/system";
import type { Transcript } from "../api/transcripts";
import { computeProcessingPollDelay, getErrorStatus } from "../utils/processing";
import {
  normalizeSupportedFormats,
  validateAudioSelection,
} from "../utils/audioValidation";
import {
  createSubmissionUnknownFailure,
  createTranscriptionFailure,
  describeTranscriptPollError,
  describeTranscriptionError,
  describeUploadError,
} from "../utils/uploadErrors";
import type { UploadFailure } from "../utils/uploadErrors";

export type UploadPhase =
  | "idle"
  | "ready"
  | "uploading"
  | "server_validating"
  | "uploaded"
  | "submitting_transcription"
  | "queued"
  | "transcribing"
  | "completed"
  | "cancelled"
  | "failed"
  | "submission_unknown";

export type UploadRateLimitScope = "upload" | "transcription";

export type UploadState = {
  phase: UploadPhase;
  file: File | null;
  uploadKey: string | null;
  fileIssue: string | null;
  progress: UploadProgress | null;
  meetingId: string | null;
  meetingTitle: string | null;
  error: UploadFailure | null;
  warning: string | null;
  rateLimitUntil: number | null;
  rateLimitScope: UploadRateLimitScope | null;
  background: boolean;
  pollStartedAt: number | null;
};

export type UploadNotification = {
  id: string;
  meetingId: string;
  title: string | null;
  kind: "completed";
};

type UploadAction =
  | { type: "FILE_SELECTED"; file: File; uploadKey: string }
  | { type: "FILE_REJECTED"; message: string }
  | { type: "REMOVE_FILE" }
  | { type: "START_UPLOAD" }
  | { type: "UPLOAD_PROGRESS"; progress: UploadProgress }
  | { type: "TRANSFER_COMPLETE" }
  | { type: "UPLOAD_ACCEPTED"; metadata: AudioUploadMetadata }
  | { type: "START_TRANSCRIPTION" }
  | {
      type: "TRANSCRIPTION_ACCEPTED";
      status: "queued" | "processing" | "transcribing" | "completed";
      now: number;
    }
  | {
      type: "POLL_UPDATE";
      status: "queued" | "processing" | "transcribing" | "completed";
    }
  | {
      type: "UPLOAD_FAILED";
      error: UploadFailure;
      rateLimitUntil?: number | null;
      rateLimitScope?: UploadRateLimitScope | null;
    }
  | {
      type: "TRANSCRIPTION_FAILED";
      error: UploadFailure;
      rateLimitUntil?: number | null;
      rateLimitScope?: UploadRateLimitScope | null;
    }
  | { type: "SUBMISSION_UNKNOWN"; message: string }
  | { type: "CHECK_WARNING"; message: string }
  | {
      type: "POLL_WARNING";
      message: string;
      rateLimitUntil?: number | null;
      rateLimitScope?: UploadRateLimitScope | null;
    }
  | { type: "UPLOAD_CANCELLED" }
  | { type: "CHOOSE_ANOTHER" }
  | { type: "SET_BACKGROUND"; background: boolean }
  | { type: "RESET" };

const initialState: UploadState = {
  phase: "idle",
  file: null,
  uploadKey: null,
  fileIssue: null,
  progress: null,
  meetingId: null,
  meetingTitle: null,
  error: null,
  warning: null,
  rateLimitUntil: null,
  rateLimitScope: null,
  background: false,
  pollStartedAt: null,
};

const acceptedProcessingPhases: UploadPhase[] = [
  "uploaded",
  "submitting_transcription",
  "queued",
  "transcribing",
];

function isAcceptedProcessingPhase(phase: UploadPhase): boolean {
  return acceptedProcessingPhases.includes(phase);
}

function newUploadKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // File uploads can still work on HTTP origins where randomUUID is unavailable.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

function reducer(state: UploadState, action: UploadAction): UploadState {
  switch (action.type) {
    case "FILE_SELECTED": {
      if (
        ![
          "idle",
          "ready",
          "cancelled",
        ].includes(state.phase) &&
        !(state.phase === "failed" && state.meetingId === null)
      ) {
        return state;
      }
      return {
        ...state,
        phase: "ready",
        file: action.file,
        uploadKey: action.uploadKey,
        fileIssue: null,
        progress: null,
        meetingId: null,
        meetingTitle: null,
        error: null,
        warning: null,
        background: false,
        pollStartedAt: null,
      };
    }

    case "FILE_REJECTED": {
      if (
        isAcceptedProcessingPhase(state.phase) ||
        state.phase === "uploading" ||
        state.phase === "server_validating" ||
        state.phase === "completed" ||
        state.phase === "submission_unknown"
      ) {
        return state;
      }
      return {
        ...state,
        phase: "idle",
        file: null,
        uploadKey: null,
        fileIssue: action.message,
        progress: null,
        meetingId: null,
        meetingTitle: null,
        error: null,
        warning: null,
        background: false,
        pollStartedAt: null,
      };
    }

    case "REMOVE_FILE": {
      if (state.phase !== "idle" && state.phase !== "ready") {
        return state;
      }
      return {
        ...state,
        phase: "idle",
        file: null,
        uploadKey: null,
        fileIssue: null,
        progress: null,
        error: null,
      };
    }

    case "START_UPLOAD": {
      const canRetryFailedUpload =
        state.phase === "failed" && state.meetingId === null;
      if (
        (!state.file || (state.phase !== "ready" && !canRetryFailedUpload))
      ) {
        return state;
      }
      return {
        ...state,
        phase: "uploading",
        fileIssue: null,
        progress: { loaded: 0, total: null, percent: null },
        meetingId: null,
        meetingTitle: null,
        error: null,
        warning: null,
        rateLimitUntil: null,
        rateLimitScope: null,
        background: false,
        pollStartedAt: null,
      };
    }

    case "UPLOAD_PROGRESS": {
      if (state.phase !== "uploading") {
        return state;
      }
      return { ...state, progress: action.progress };
    }

    case "TRANSFER_COMPLETE": {
      if (state.phase !== "uploading") {
        return state;
      }
      return { ...state, phase: "server_validating", warning: null };
    }

    case "UPLOAD_ACCEPTED": {
      if (state.phase !== "uploading" && state.phase !== "server_validating") {
        return state;
      }
      return {
        ...state,
        phase: "uploaded",
        file: null,
        uploadKey: null,
        fileIssue: null,
        progress: null,
        meetingId: action.metadata.id,
        meetingTitle: action.metadata.original_filename,
        error: null,
        warning: null,
        rateLimitUntil: null,
        rateLimitScope: null,
        background: false,
        pollStartedAt: null,
      };
    }

    case "START_TRANSCRIPTION": {
      if (
        (state.phase !== "uploaded" && state.phase !== "failed") ||
        !state.meetingId
      ) {
        return state;
      }
      return {
        ...state,
        phase: "submitting_transcription",
        error: null,
        warning: null,
        rateLimitUntil: null,
        rateLimitScope: null,
        pollStartedAt: null,
      };
    }

    case "TRANSCRIPTION_ACCEPTED": {
      if (action.status === "completed") {
        return {
          ...state,
          phase: "completed",
          error: null,
          warning: null,
          rateLimitUntil: null,
          rateLimitScope: null,
          pollStartedAt: null,
        };
      }
      return {
        ...state,
        phase: action.status === "queued" ? "queued" : "transcribing",
        error: null,
        warning: null,
        rateLimitUntil: null,
        rateLimitScope: null,
        pollStartedAt: action.now,
      };
    }

    case "POLL_UPDATE": {
      if (state.phase !== "queued" && state.phase !== "transcribing") {
        return state;
      }
      if (action.status === "completed") {
        return {
          ...state,
          phase: "completed",
          error: null,
          warning: null,
          rateLimitUntil: null,
          rateLimitScope: null,
          pollStartedAt: null,
        };
      }
      const phase = action.status === "queued" ? "queued" : "transcribing";
      if (state.phase === phase && state.warning === null) {
        return state;
      }
      return {
        ...state,
        phase,
        warning: null,
        error: null,
        rateLimitUntil: state.rateLimitScope === "transcription" ? null : state.rateLimitUntil,
        rateLimitScope: state.rateLimitScope === "transcription" ? null : state.rateLimitScope,
      };
    }

    case "UPLOAD_FAILED": {
      if (state.phase !== "uploading" && state.phase !== "server_validating") {
        return state;
      }
      return {
        ...state,
        phase: "failed",
        progress: null,
        meetingId: null,
        meetingTitle: null,
        error: action.error,
        warning: null,
        rateLimitUntil: action.rateLimitUntil ?? null,
        rateLimitScope: action.rateLimitScope ?? null,
        background: false,
        pollStartedAt: null,
      };
    }

    case "TRANSCRIPTION_FAILED": {
      if (!state.meetingId) {
        return state;
      }
      return {
        ...state,
        phase: "failed",
        file: null,
        uploadKey: null,
        error: action.error,
        warning: null,
        rateLimitUntil: action.rateLimitUntil ?? null,
        rateLimitScope: action.rateLimitScope ?? null,
        pollStartedAt: null,
      };
    }

    case "SUBMISSION_UNKNOWN": {
      if (!state.meetingId) {
        return state;
      }
      return {
        ...state,
        phase: "submission_unknown",
        file: null,
        uploadKey: null,
        error: createSubmissionUnknownFailure(action.message),
        warning: null,
        rateLimitUntil: null,
        rateLimitScope: null,
        pollStartedAt: null,
      };
    }

    case "CHECK_WARNING": {
      if (state.warning === action.message) {
        return state;
      }
      return { ...state, warning: action.message };
    }

    case "POLL_WARNING": {
      if (state.phase !== "queued" && state.phase !== "transcribing") {
        return state;
      }
      const sameRateLimit =
        action.rateLimitScope === undefined ||
        (state.rateLimitScope === action.rateLimitScope &&
          state.rateLimitUntil === (action.rateLimitUntil ?? null));
      if (state.warning === action.message && sameRateLimit) {
        return state;
      }
      return {
        ...state,
        warning: action.message,
        ...(action.rateLimitScope !== undefined
          ? {
              rateLimitScope: action.rateLimitScope,
              rateLimitUntil: action.rateLimitUntil ?? null,
            }
          : {}),
      };
    }

    case "UPLOAD_CANCELLED": {
      if (state.phase !== "uploading" && state.phase !== "server_validating") {
        return state;
      }
      return {
        ...initialState,
        phase: "cancelled",
      };
    }

    case "CHOOSE_ANOTHER": {
      if (
        state.phase === "uploading" ||
        state.phase === "server_validating" ||
        isAcceptedProcessingPhase(state.phase) ||
        state.phase === "completed" ||
        state.phase === "submission_unknown"
      ) {
        return state;
      }
      return {
        ...initialState,
        rateLimitUntil:
          state.rateLimitScope === "upload" ? state.rateLimitUntil : null,
        rateLimitScope:
          state.rateLimitScope === "upload" ? state.rateLimitScope : null,
      };
    }

    case "SET_BACKGROUND": {
      return { ...state, background: action.background };
    }

    case "RESET": {
      return initialState;
    }

    default:
      return state;
  }
}

type UploadConfig = {
  supportedFormats: string[];
  maxUploadSizeMb: number | null;
  maxDurationMinutes: number | null;
};

type UploadContextValue = {
  state: UploadState;
  dialogOpen: boolean;
  notifications: UploadNotification[];
  supportedFormats: string[];
  maxUploadSizeMb: number | null;
  maxDurationMinutes: number | null;
  configLoading: boolean;
  configError: boolean;
  aiConfigured: boolean | null;
  checkingStatus: boolean;
  trackedMeetingId: string | null;
  trackingProcessing: boolean;
  selectFiles: (files: File[]) => void;
  removeFile: () => void;
  chooseAnotherFile: () => void;
  startUpload: () => Promise<void>;
  cancelUpload: () => void;
  startTranscription: () => Promise<void>;
  retryTranscription: () => Promise<void>;
  checkStatus: () => Promise<void>;
  openDialog: () => void;
  openBackgroundDialog: () => void;
  closeDialog: () => void;
  continueInBackground: () => void;
  resetUpload: () => void;
  dismissNotification: (id: string) => void;
};

const UploadContext = createContext<UploadContextValue | null>(null);

export function UploadProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [state, dispatch] = useReducer(reducer, initialState);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [notifications, setNotifications] = useState<UploadNotification[]>([]);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const checkingRef = useRef(false);

  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const operationRef = useRef(0);
  const uploadInFlightRef = useRef(false);
  const transcriptionInFlightRef = useRef(false);
  const transcriptionOpRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const notifiedMeetingsRef = useRef<Set<string>>(new Set());

  const systemQuery = useQuery({
    queryKey: ["system-status"],
    queryFn: ({ signal }) => getSystemStatus(signal),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const supportedFormats = useMemo(
    () => normalizeSupportedFormats(systemQuery.data?.supported_upload_formats),
    [systemQuery.data],
  );
  const maxUploadSizeMb = systemQuery.data?.max_upload_size_mb ?? null;
  const maxDurationMinutes = systemQuery.data?.max_recording_duration_minutes ?? null;
  const config = useMemo<UploadConfig>(
    () => ({ supportedFormats, maxUploadSizeMb, maxDurationMinutes }),
    [supportedFormats, maxUploadSizeMb, maxDurationMinutes],
  );

  const invalidateMeeting = useCallback(
    (meetingId: string) => {
      void Promise.all([
        queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["transcript", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["meetings"] }),
        queryClient.invalidateQueries({ queryKey: ["insights", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["tasks", meetingId] }),
      ]);
    },
    [queryClient],
  );

  const notifyCompletion = useCallback(
    (meetingId: string, title: string | null) => {
      const current = stateRef.current;
      if (!current.background || current.meetingId !== meetingId) {
        return;
      }
      if (notifiedMeetingsRef.current.has(meetingId)) {
        return;
      }
      notifiedMeetingsRef.current.add(meetingId);
      setNotifications((currentNotifications) => {
        if (
          currentNotifications.some(
            (item) => item.meetingId === meetingId && item.kind === "completed",
          )
        ) {
          return currentNotifications;
        }
        return [
          ...currentNotifications,
          {
            id: `${meetingId}-${Date.now()}`,
            meetingId,
            title,
            kind: "completed",
          },
        ];
      });
    },
    [],
  );

  const trackedMeetingId = state.meetingId;
  const pollingEnabled = Boolean(
    trackedMeetingId &&
      (state.phase === "queued" || state.phase === "transcribing"),
  );

  // GET /transcript also advances provider processing and persists the result.
  const transcriptQuery = useQuery({
    queryKey: ["transcript", trackedMeetingId],
    queryFn: () => {
      if (!trackedMeetingId) {
        throw new Error("No active transcription");
      }
      return getTranscript(trackedMeetingId);
    },
    enabled: pollingEnabled,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    refetchInterval: (query) => {
      if (!pollingEnabled || !trackedMeetingId) {
        return false;
      }
      const startedAt = stateRef.current.pollStartedAt ?? Date.now();
      const error = query.state.error;
      if (error && query.state.errorUpdatedAt >= startedAt) {
        const classification = describeTranscriptPollError(error);
        if (classification.kind === "submission_unknown" || classification.kind === "failure") {
          return false;
        }
        if (classification.retryAfterSeconds !== null) {
          return Math.max(1000, classification.retryAfterSeconds * 1000);
        }
        return 5000;
      }
      const status = query.state.data?.status;
      if (status === "completed" || status === "failed") {
        return false;
      }
      return computeProcessingPollDelay(Date.now() - startedAt);
    },
  });

  useEffect(() => {
    if (!pollingEnabled || !trackedMeetingId) {
      return;
    }
    const data = transcriptQuery.data;
    if (!data) {
      return;
    }
    const startedAt = state.pollStartedAt ?? 0;
    if (transcriptQuery.dataUpdatedAt < startedAt) {
      return;
    }
    if (
      transcriptQuery.error &&
      transcriptQuery.errorUpdatedAt > transcriptQuery.dataUpdatedAt
    ) {
      return;
    }

    if (data.status === "completed") {
      if (state.phase !== "completed") {
        dispatch({ type: "POLL_UPDATE", status: "completed" });
        invalidateMeeting(trackedMeetingId);
        notifyCompletion(trackedMeetingId, state.meetingTitle);
      }
      return;
    }

    if (data.status === "failed") {
      if (state.phase !== "failed") {
        dispatch({
          type: "TRANSCRIPTION_FAILED",
          error: createTranscriptionFailure(),
          rateLimitUntil: null,
          rateLimitScope: null,
        });
        invalidateMeeting(trackedMeetingId);
      }
      return;
    }

    if (data.status === "queued") {
      if (state.phase !== "queued" && state.phase !== "transcribing") {
        dispatch({ type: "POLL_UPDATE", status: "queued" });
      } else if (state.warning !== null) {
        dispatch({ type: "POLL_UPDATE", status: "queued" });
      }
      return;
    }

    if (data.status === "processing" || data.status === "transcribing") {
      if (state.phase !== "transcribing" || state.warning !== null) {
        dispatch({ type: "POLL_UPDATE", status: "processing" });
      }
    }
  }, [
    pollingEnabled,
    trackedMeetingId,
    transcriptQuery.data,
    transcriptQuery.dataUpdatedAt,
    transcriptQuery.error,
    transcriptQuery.errorUpdatedAt,
    state.phase,
    state.pollStartedAt,
    state.meetingTitle,
    state.warning,
    invalidateMeeting,
    notifyCompletion,
  ]);

  useEffect(() => {
    if (!pollingEnabled || !trackedMeetingId) {
      return;
    }
    const error = transcriptQuery.error;
    if (!error) {
      return;
    }
    const startedAt = state.pollStartedAt ?? 0;
    if (transcriptQuery.errorUpdatedAt < startedAt) {
      return;
    }

    const classification = describeTranscriptPollError(error);
    if (classification.kind === "submission_unknown") {
      dispatch({ type: "SUBMISSION_UNKNOWN", message: classification.message });
      invalidateMeeting(trackedMeetingId);
      return;
    }
    if (classification.kind === "failure") {
      dispatch({
        type: "TRANSCRIPTION_FAILED",
        error: createTranscriptionFailure(classification.message),
        rateLimitUntil: null,
        rateLimitScope: null,
      });
      invalidateMeeting(trackedMeetingId);
      return;
    }
    if (classification.kind === "rate_limit") {
      const until = classification.retryAfterSeconds !== null
        ? Date.now() + classification.retryAfterSeconds * 1000
        : null;
      dispatch({
        type: "POLL_WARNING",
        message: classification.message,
        rateLimitUntil: until,
        rateLimitScope: "transcription",
      });
      return;
    }
    dispatch({ type: "POLL_WARNING", message: classification.message });
  }, [
    pollingEnabled,
    trackedMeetingId,
    transcriptQuery.error,
    transcriptQuery.errorUpdatedAt,
    state.pollStartedAt,
    invalidateMeeting,
  ]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function handleTranscriptionResult(
    meetingId: string,
    result: Transcript,
    op: number,
  ) {
    if (operationRef.current !== op) {
      return;
    }
    const now = Date.now();
    if (result.status === "completed") {
      dispatch({ type: "TRANSCRIPTION_ACCEPTED", status: "completed", now });
      invalidateMeeting(meetingId);
      notifyCompletion(meetingId, stateRef.current.meetingTitle);
      return;
    }
    if (result.status === "failed") {
      dispatch({
        type: "TRANSCRIPTION_FAILED",
        error: createTranscriptionFailure(),
        rateLimitUntil: null,
        rateLimitScope: null,
      });
      invalidateMeeting(meetingId);
      return;
    }
    if (result.status === "queued" || result.status === "processing") {
      dispatch({ type: "TRANSCRIPTION_ACCEPTED", status: result.status, now });
      invalidateMeeting(meetingId);
      return;
    }
    dispatch({
      type: "TRANSCRIPTION_FAILED",
      error: createTranscriptionFailure(),
      rateLimitUntil: null,
      rateLimitScope: null,
    });
    invalidateMeeting(meetingId);
  }

  async function resolveMeetingStatus(
    meetingId: string,
    op: number,
    fallback?: UploadFailure,
  ) {
    try {
      const meeting = await getMeeting(meetingId);
      if (operationRef.current !== op) {
        return;
      }
      const now = Date.now();
      if (meeting.status === "transcribed") {
        dispatch({ type: "TRANSCRIPTION_ACCEPTED", status: "completed", now });
        invalidateMeeting(meetingId);
        notifyCompletion(meetingId, stateRef.current.meetingTitle);
        return;
      }
      if (
        meeting.status === "submitting" ||
        meeting.status === "transcribing" ||
        meeting.status === "queued" ||
        meeting.status === "processing"
      ) {
        dispatch({
          type: "TRANSCRIPTION_ACCEPTED",
          status: meeting.status === "queued" ? "queued" : "processing",
          now,
        });
        invalidateMeeting(meetingId);
        return;
      }
      if (meeting.status === "submission_unknown") {
        dispatch({
          type: "SUBMISSION_UNKNOWN",
          message: "We could not confirm whether transcription started. Check the meeting status before trying again.",
        });
        invalidateMeeting(meetingId);
        return;
      }
      if (meeting.status === "failed") {
        dispatch({
          type: "TRANSCRIPTION_FAILED",
          error: createTranscriptionFailure(),
          rateLimitUntil: null,
          rateLimitScope: null,
        });
        invalidateMeeting(meetingId);
        return;
      }
      if (meeting.status === "uploaded") {
        dispatch({
          type: "TRANSCRIPTION_FAILED",
          error: createTranscriptionFailure(
            "Transcription has not started yet. You can retry transcription without uploading again.",
          ),
          rateLimitUntil: null,
          rateLimitScope: null,
        });
        invalidateMeeting(meetingId);
        return;
      }
      if (fallback) {
        if (fallback.kind === "submission_unknown") {
          dispatch({ type: "SUBMISSION_UNKNOWN", message: fallback.message });
        } else {
          dispatch({
            type: "TRANSCRIPTION_FAILED",
            error: fallback,
            rateLimitUntil: null,
            rateLimitScope: null,
          });
        }
      } else {
        dispatch({
          type: "CHECK_WARNING",
          message: "Could not determine the current processing status. Try checking again.",
        });
      }
    } catch {
      if (operationRef.current !== op) {
        return;
      }
      if (fallback) {
        if (fallback.kind === "submission_unknown") {
          dispatch({ type: "SUBMISSION_UNKNOWN", message: fallback.message });
        } else {
          dispatch({
            type: "TRANSCRIPTION_FAILED",
            error: fallback,
            rateLimitUntil: null,
            rateLimitScope: null,
          });
        }
      } else {
        dispatch({
          type: "CHECK_WARNING",
          message: "Could not check processing status. Check your connection and try again.",
        });
      }
    }
  }

  async function runTranscription(
    meetingId: string,
    op: number,
    mode: "initial" | "retry",
  ) {
    if (transcriptionInFlightRef.current) {
      return;
    }
    transcriptionInFlightRef.current = true;
    transcriptionOpRef.current = op;
    dispatch({ type: "START_TRANSCRIPTION" });

    try {
      let result: Transcript;
      try {
        result = mode === "initial"
          ? await transcribeMeeting(meetingId)
          : await retryTranscriptionRequest(meetingId);
      } catch (error) {
        if (operationRef.current !== op) {
          return;
        }
        const status = getErrorStatus(error);
        if (status === 409) {
          await resolveMeetingStatus(
            meetingId,
            op,
            describeTranscriptionError(error, config),
          );
          return;
        }

        const failure = describeTranscriptionError(error, config);
        if (failure.kind === "submission_unknown") {
          dispatch({ type: "SUBMISSION_UNKNOWN", message: failure.message });
        } else {
          const isRateLimit = failure.kind === "rate_limit";
          const until = isRateLimit && failure.retryAfterSeconds !== null
            ? Date.now() + failure.retryAfterSeconds * 1000
            : null;
          dispatch({
            type: "TRANSCRIPTION_FAILED",
            error: failure,
            rateLimitUntil: until,
            rateLimitScope: isRateLimit ? "transcription" : null,
          });
        }
        invalidateMeeting(meetingId);
        return;
      }

      await handleTranscriptionResult(meetingId, result, op);
    } finally {
      if (transcriptionOpRef.current === op) {
        transcriptionInFlightRef.current = false;
        transcriptionOpRef.current = null;
      }
    }
  }

  async function startUpload(): Promise<void> {
    const current = stateRef.current;
    const canRetryFailedUpload =
      current.phase === "failed" && current.meetingId === null;
    if (
      !current.file ||
      !current.uploadKey ||
      (current.phase !== "ready" && !canRetryFailedUpload) ||
      uploadInFlightRef.current
    ) {
      return;
    }
    if (
      current.rateLimitScope === "upload" &&
      current.rateLimitUntil !== null &&
      Date.now() < current.rateLimitUntil
    ) {
      return;
    }

    const file = current.file;
    const op = ++operationRef.current;
    uploadInFlightRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    dispatch({ type: "START_UPLOAD" });

    let metadata: AudioUploadMetadata;
    try {
      metadata = await uploadAudioFile(file, {
        idempotencyKey: current.uploadKey,
        signal: controller.signal,
        onProgress: (progress) => {
          if (operationRef.current === op) {
            if (progress.percent === 100) {
              dispatch({ type: "TRANSFER_COMPLETE" });
            } else {
              dispatch({ type: "UPLOAD_PROGRESS", progress });
            }
          }
        },
        onTransferComplete: () => {
          if (operationRef.current === op) {
            dispatch({ type: "TRANSFER_COMPLETE" });
          }
        },
      });
    } catch (error) {
      if (operationRef.current !== op) {
        return;
      }
      uploadInFlightRef.current = false;
      abortRef.current = null;
      if (isUploadAbortedError(error)) {
        dispatch({ type: "UPLOAD_CANCELLED" });
        void queryClient.invalidateQueries({ queryKey: ["meetings"] });
        return;
      }

      const failure = describeUploadError(error, config);
      const isRateLimit = failure.kind === "rate_limit";
      const until = isRateLimit && failure.retryAfterSeconds !== null
        ? Date.now() + failure.retryAfterSeconds * 1000
        : null;
      dispatch({
        type: "UPLOAD_FAILED",
        error: failure,
        rateLimitUntil: until,
        rateLimitScope: isRateLimit ? "upload" : null,
      });
      return;
    }

    if (operationRef.current !== op) {
      return;
    }
    uploadInFlightRef.current = false;
    abortRef.current = null;
    dispatch({ type: "UPLOAD_ACCEPTED", metadata });
    void queryClient.invalidateQueries({ queryKey: ["meetings"] });
    await runTranscription(metadata.id, op, "initial");
  }

  function cancelUpload() {
    const current = stateRef.current;
    if (current.phase !== "uploading" && current.phase !== "server_validating") {
      return;
    }
    operationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    uploadInFlightRef.current = false;
    dispatch({ type: "UPLOAD_CANCELLED" });
    // The server may already have stored a meeting for a partially received file.
    void queryClient.invalidateQueries({ queryKey: ["meetings"] });
  }

  async function startTranscription(): Promise<void> {
    const current = stateRef.current;
    if (!current.meetingId || transcriptionInFlightRef.current) {
      return;
    }
    if (current.phase !== "uploaded" && current.phase !== "failed") {
      return;
    }
    if (
      current.rateLimitScope === "transcription" &&
      current.rateLimitUntil !== null &&
      Date.now() < current.rateLimitUntil
    ) {
      return;
    }
    const op = ++operationRef.current;
    await runTranscription(current.meetingId, op, "retry");
  }

  async function checkStatus(): Promise<void> {
    const current = stateRef.current;
    if (!current.meetingId || checkingRef.current) {
      return;
    }
    const op = ++operationRef.current;
    checkingRef.current = true;
    setCheckingStatus(true);
    try {
      await resolveMeetingStatus(current.meetingId, op);
    } finally {
      checkingRef.current = false;
      setCheckingStatus(false);
    }
  }

  function selectFiles(files: File[]) {
    const current = stateRef.current;
    const canSelect =
      current.phase === "idle" ||
      current.phase === "ready" ||
      current.phase === "cancelled" ||
      (current.phase === "failed" && current.meetingId === null);
    if (!canSelect) {
      return;
    }

    const result = validateAudioSelection(files, config);
    if (result.issue) {
      dispatch({ type: "FILE_REJECTED", message: result.issue.message });
      return;
    }
    if (result.file) {
      // Retrying keeps this key. Selecting the same file again is a new upload.
      dispatch({ type: "FILE_SELECTED", file: result.file, uploadKey: newUploadKey() });
    }
  }

  function removeFile() {
    dispatch({ type: "REMOVE_FILE" });
  }

  function chooseAnotherFile() {
    dispatch({ type: "CHOOSE_ANOTHER" });
  }

  const openDialog = useCallback(() => {
    const current = stateRef.current;
    if (
      current.phase === "completed" ||
      current.phase === "failed" ||
      current.phase === "cancelled" ||
      current.phase === "submission_unknown"
    ) {
      const oldMeetingId = current.meetingId;
      stateRef.current = initialState;
      dispatch({ type: "RESET" });
      setNotifications((items) =>
        items.filter((item) => item.meetingId !== oldMeetingId),
      );
    }
    stateRef.current = { ...stateRef.current, background: false };
    dispatch({ type: "SET_BACKGROUND", background: false });
    setDialogOpen(true);
  }, []);

  const openBackgroundDialog = useCallback(() => {
    stateRef.current = { ...stateRef.current, background: false };
    dispatch({ type: "SET_BACKGROUND", background: false });
    setDialogOpen(true);
  }, []);

  const resetUpload = useCallback(() => {
    const oldMeetingId = stateRef.current.meetingId;
    operationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    uploadInFlightRef.current = false;
    transcriptionInFlightRef.current = false;
    transcriptionOpRef.current = null;
    stateRef.current = initialState;
    dispatch({ type: "RESET" });
    setNotifications((items) =>
      items.filter((item) => item.meetingId !== oldMeetingId),
    );
  }, []);

  const closeDialog = useCallback(() => {
    const current = stateRef.current;
    if (isAcceptedProcessingPhase(current.phase)) {
      stateRef.current = { ...stateRef.current, background: true };
      dispatch({ type: "SET_BACKGROUND", background: true });
      setDialogOpen(false);
      return;
    }
    if (current.phase === "uploading" || current.phase === "server_validating") {
      return;
    }
    const oldMeetingId = current.meetingId;
    operationRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    uploadInFlightRef.current = false;
    transcriptionInFlightRef.current = false;
    transcriptionOpRef.current = null;
    stateRef.current = initialState;
    dispatch({ type: "RESET" });
    setNotifications((items) =>
      items.filter((item) => item.meetingId !== oldMeetingId),
    );
    setDialogOpen(false);
  }, []);

  const continueInBackground = useCallback(() => {
    const current = stateRef.current;
    if (!isAcceptedProcessingPhase(current.phase)) {
      return;
    }
    stateRef.current = { ...stateRef.current, background: true };
    dispatch({ type: "SET_BACKGROUND", background: true });
    setDialogOpen(false);
  }, []);

  const dismissNotification = useCallback((id: string) => {
    setNotifications((current) =>
      current.filter((item) => item.id !== id),
    );
  }, []);

  const trackingProcessing = Boolean(
    trackedMeetingId &&
      (pollingEnabled || state.phase === "submitting_transcription"),
  );

  const value: UploadContextValue = {
    state,
    dialogOpen,
    notifications,
    supportedFormats,
    maxUploadSizeMb,
    maxDurationMinutes,
    configLoading: systemQuery.isPending,
    configError: systemQuery.isError,
    aiConfigured: systemQuery.data?.groq_configured ?? null,
    checkingStatus,
    trackedMeetingId,
    trackingProcessing,
    selectFiles,
    removeFile,
    chooseAnotherFile,
    startUpload,
    cancelUpload,
    startTranscription,
    retryTranscription: startTranscription,
    checkStatus,
    openDialog,
    openBackgroundDialog,
    closeDialog,
    continueInBackground,
    resetUpload,
    dismissNotification,
  };

  return (
    <UploadContext.Provider value={value}>
      {children}
    </UploadContext.Provider>
  );
}

export function useAudioUpload(): UploadContextValue {
  const context = useContext(UploadContext);
  if (!context) {
    throw new Error("useAudioUpload must be used inside UploadProvider");
  }
  return context;
}
