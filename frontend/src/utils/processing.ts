export const ACTIVE_PROCESSING_STATUSES = [
  "submitting",
  "queued",
  "transcribing",
  "processing",
] as const;

export function isProcessingStatus(status: string | null | undefined): boolean {
  return status
    ? (ACTIVE_PROCESSING_STATUSES as readonly string[]).includes(status)
    : false;
}

// Poll frequently at first, then gradually reduce request frequency for long jobs.
export function computeProcessingPollDelay(elapsedMs: number): number {
  if (elapsedMs < 30_000) {
    return 2500;
  }
  if (elapsedMs < 120_000) {
    return 5000;
  }
  return 10_000;
}

// Retry-After may be a number of seconds or an HTTP date.
export function parseRetryAfterSeconds(
  value: string | null | undefined,
  nowMs = Date.now(),
): number | null {
  if (!value) {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (!Number.isFinite(seconds) || seconds < 0) {
      return null;
    }
    return Math.ceil(seconds);
  }

  const date = Date.parse(trimmed);
  if (!Number.isFinite(date)) {
    return null;
  }
  return Math.max(0, Math.ceil((date - nowMs) / 1000));
}

export function getErrorStatus(error: unknown): number | null {
  if (
    error &&
    typeof error === "object" &&
    "status" in error &&
    typeof error.status === "number"
  ) {
    return error.status;
  }
  return null;
}

export function getErrorRetryAfter(error: unknown): string | null {
  if (
    error &&
    typeof error === "object" &&
    "retryAfter" in error &&
    typeof error.retryAfter === "string"
  ) {
    return error.retryAfter;
  }
  return null;
}

export function getErrorRetryAfterSeconds(error: unknown): number | null {
  return parseRetryAfterSeconds(getErrorRetryAfter(error));
}

export function isUncertainTranscriptionError(error: unknown): boolean {
  const message = (
    error instanceof Error ? error.message : String(error ?? "")
  ).toLowerCase();
  return (
    message.includes("unconfirmed") ||
    message.includes("uncertain") ||
    message.includes("check provider job") ||
    message.includes("submission pending") ||
    message.includes("already started")
  );
}
