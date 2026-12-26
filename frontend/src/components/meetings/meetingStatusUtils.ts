const activeStatuses = new Set([
  "recording",
  "submitting",
  "submission_unknown",
  "transcribing",
  "queued",
  "processing",
]);

export function isMeetingActive(status: string) {
  return activeStatuses.has(status);
}
