import { unsupportedFormatMessage } from "./audioValidation";
import {
  getErrorRetryAfterSeconds,
  getErrorStatus,
  isUncertainTranscriptionError,
} from "./processing";

export type UploadErrorKind =
  | "format"
  | "empty"
  | "too_large"
  | "invalid_audio"
  | "network"
  | "rate_limit"
  | "server"
  | "transcription_failed"
  | "submission_unknown"
  | "conflict"
  | "not_found"
  | "unavailable"
  | "timeout"
  | "unknown";

export type UploadErrorStage = "validation" | "upload" | "transcription";

export type UploadFailure = {
  kind: UploadErrorKind;
  message: string;
  status: number | null;
  retryAfterSeconds: number | null;
  stage: UploadErrorStage;
  canRetryUpload: boolean;
  canRetryTranscription: boolean;
  canCheckStatus: boolean;
  canChooseAnother: boolean;
};

export type UploadErrorConfig = {
  supportedFormats: readonly string[];
  maxUploadSizeMb: number | null;
  maxDurationMinutes: number | null;
};

const TRANSCRIPTION_FAILED_MESSAGE =
  "Your recording was saved, but transcription could not finish.";
const SUBMISSION_UNKNOWN_MESSAGE =
  "We could not confirm whether transcription started. Check the meeting status before trying again.";

function failure(
  partial: Partial<UploadFailure> &
    Pick<UploadFailure, "kind" | "message" | "stage">,
): UploadFailure {
  return {
    status: null,
    retryAfterSeconds: null,
    canRetryUpload: false,
    canRetryTranscription: false,
    canCheckStatus: false,
    canChooseAnother: false,
    ...partial,
  };
}

export function describeUploadError(
  error: unknown,
  config: UploadErrorConfig,
): UploadFailure {
  const status = getErrorStatus(error);
  const detail = error instanceof Error ? error.message : "";
  const lower = detail.toLowerCase();
  const retryAfterSeconds = getErrorRetryAfterSeconds(error);

  if (status === 409 || status === 410) {
    return failure({
      kind: "conflict",
      message: status === 410
        ? "This meeting was deleted. Select the file again to start a new upload."
        : "This upload is linked to a different file. Select your file again.",
      status,
      stage: "upload",
      canChooseAnother: true,
    });
  }

  if (status === 415) {
    return failure({
      kind: "format",
      message: unsupportedFormatMessage(config.supportedFormats),
      status,
      stage: "upload",
      canChooseAnother: true,
    });
  }

  if (status === 400) {
    return failure({
      kind: lower.includes("empty") ? "empty" : "invalid_audio",
      message: lower.includes("empty")
        ? "This audio file is empty."
        : "The upload could not be accepted. Choose another file.",
      status,
      stage: "upload",
      canChooseAnother: true,
    });
  }

  if (status === 413) {
    if (lower.includes("duration")) {
      return failure({
        kind: "too_large",
        message: config.maxDurationMinutes !== null
          ? `This recording exceeds the maximum allowed duration of ${config.maxDurationMinutes} minutes.`
          : "This recording exceeds the maximum allowed duration.",
        status,
        stage: "upload",
        canChooseAnother: true,
      });
    }
    return failure({
      kind: "too_large",
      message: config.maxUploadSizeMb !== null
        ? `This file exceeds the ${config.maxUploadSizeMb} MB upload limit.`
        : "This file is larger than the upload limit.",
      status,
      stage: "upload",
      canChooseAnother: true,
    });
  }

  if (status === 422) {
    return failure({
      kind: "invalid_audio",
      message: "This recording could not be read. Try another audio file.",
      status,
      stage: "upload",
      canChooseAnother: true,
    });
  }

  if (status === 429) {
    return failure({
      kind: "rate_limit",
      message: "Too many requests. Please try again shortly.",
      status,
      retryAfterSeconds,
      stage: "upload",
      canRetryUpload: true,
      canChooseAnother: true,
    });
  }

  if (status === 0 || status === null) {
    return failure({
      kind: "network",
      message: "Upload interrupted. Check your connection.",
      status,
      stage: "upload",
      canRetryUpload: true,
      canChooseAnother: true,
    });
  }

  if (status === 503) {
    return failure({
      kind: "unavailable",
      message: "Audio processing is temporarily unavailable. Please try again shortly.",
      status,
      stage: "upload",
      canRetryUpload: true,
      canChooseAnother: true,
    });
  }

  if (status === 500) {
    return failure({
      kind: "server",
      message: "The recording could not be saved. Please try again.",
      status,
      stage: "upload",
      canRetryUpload: true,
      canChooseAnother: true,
    });
  }

  if (status >= 500) {
    return failure({
      kind: "server",
      message: "The server could not complete the upload. Please try again.",
      status,
      stage: "upload",
      canRetryUpload: true,
      canChooseAnother: true,
    });
  }

  return failure({
    kind: "unknown",
    message: "The upload could not be completed. Please try again.",
    status,
    stage: "upload",
    canRetryUpload: true,
    canChooseAnother: true,
  });
}

export function describeTranscriptionError(
  error: unknown,
  _config: UploadErrorConfig,
): UploadFailure {
  const status = getErrorStatus(error);
  const detail = error instanceof Error ? error.message : "";
  const retryAfterSeconds = getErrorRetryAfterSeconds(error);

  // A network failure while submitting a paid job leaves the outcome unknown.
  if (status === 0 || status === null) {
    return failure({
      kind: "submission_unknown",
      message: SUBMISSION_UNKNOWN_MESSAGE,
      status,
      stage: "transcription",
      canCheckStatus: true,
    });
  }

  if (status === 409) {
    if (isUncertainTranscriptionError(error)) {
      return failure({
        kind: "submission_unknown",
        message: SUBMISSION_UNKNOWN_MESSAGE,
        status,
        stage: "transcription",
        canCheckStatus: true,
      });
    }
    return failure({
      kind: "conflict",
      message: detail || "Transcription could not be started in the current state.",
      status,
      stage: "transcription",
      canCheckStatus: true,
    });
  }

  if (status === 429) {
    return failure({
      kind: "rate_limit",
      message: "Too many requests. Please try again shortly.",
      status,
      retryAfterSeconds,
      stage: "transcription",
      canRetryTranscription: true,
      canCheckStatus: true,
    });
  }

  if (status === 404) {
    return failure({
      kind: "not_found",
      message: "This recording is no longer available for transcription.",
      status,
      stage: "transcription",
      canCheckStatus: true,
    });
  }

  if (status === 503) {
    return failure({
      kind: "unavailable",
      message: "The transcription service is temporarily unavailable.",
      status,
      stage: "transcription",
      canRetryTranscription: true,
      canCheckStatus: true,
    });
  }

  if (status === 504) {
    return failure({
      kind: "timeout",
      message: "The transcription service timed out. Your recording is saved; try again shortly.",
      status,
      stage: "transcription",
      canRetryTranscription: true,
      canCheckStatus: true,
    });
  }

  if (status === 502 || status >= 500 || status === 400 || status === 422) {
    return failure({
      kind: "transcription_failed",
      message: TRANSCRIPTION_FAILED_MESSAGE,
      status,
      stage: "transcription",
      canRetryTranscription: true,
      canCheckStatus: true,
    });
  }

  return failure({
    kind: "transcription_failed",
    message: TRANSCRIPTION_FAILED_MESSAGE,
    status,
    stage: "transcription",
    canRetryTranscription: true,
    canCheckStatus: true,
  });
}

export type TranscriptPollClassification = {
  kind: "submission_unknown" | "failure" | "rate_limit" | "warning";
  message: string;
  retryAfterSeconds: number | null;
};

export function describeTranscriptPollError(
  error: unknown,
): TranscriptPollClassification {
  const status = getErrorStatus(error);
  const detail = error instanceof Error ? error.message : "";
  const lower = detail.toLowerCase();
  const retryAfterSeconds = getErrorRetryAfterSeconds(error);

  if (
    isUncertainTranscriptionError(error) ||
    (status === 409 &&
      (lower.includes("pending") || lower.includes("unconfirmed")))
  ) {
    return {
      kind: "submission_unknown",
      message: SUBMISSION_UNKNOWN_MESSAGE,
      retryAfterSeconds: null,
    };
  }

  if (status === 404) {
    return {
      kind: "failure",
      message: TRANSCRIPTION_FAILED_MESSAGE,
      retryAfterSeconds: null,
    };
  }

  if (status === 429) {
    return {
      kind: "rate_limit",
      message: "Too many requests. Waiting before checking status again.",
      retryAfterSeconds,
    };
  }

  if (status === 503 || status === 502 || status === 504) {
    return {
      kind: "warning",
      message: "The transcription service is temporarily unavailable. Retrying status check…",
      retryAfterSeconds,
    };
  }

  if (status === 0 || status === null) {
    return {
      kind: "warning",
      message: "Connection interrupted. Retrying transcript status…",
      retryAfterSeconds: null,
    };
  }

  return {
    kind: "warning",
    message: "Could not refresh transcript status. Retrying…",
    retryAfterSeconds,
  };
}

export function createTranscriptionFailure(
  message: string = TRANSCRIPTION_FAILED_MESSAGE,
): UploadFailure {
  return failure({
    kind: "transcription_failed",
    message,
    stage: "transcription",
    canRetryTranscription: true,
    canCheckStatus: true,
  });
}

export function createSubmissionUnknownFailure(
  message: string = SUBMISSION_UNKNOWN_MESSAGE,
): UploadFailure {
  return failure({
    kind: "submission_unknown",
    message,
    stage: "transcription",
    canCheckStatus: true,
  });
}
