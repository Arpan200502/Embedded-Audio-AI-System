import type { Meeting } from "../types/meeting";

export class MeetingApiError extends Error {
  readonly status: number;
  readonly retryAfter: string | null;

  constructor(message: string, status: number, retryAfter: string | null) {
    super(message);
    this.name = "MeetingApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

async function readError(response: Response, fallback: string) {
  const payload: unknown = await response.json().catch(() => null);
  const detail =
    payload &&
    typeof payload === "object" &&
    "detail" in payload &&
    typeof payload.detail === "string"
      ? payload.detail
      : fallback;
  return new MeetingApiError(
    detail,
    response.status,
    response.headers.get("Retry-After"),
  );
}

export async function historyList(
  search = "",
  source = "",
  status = "",
  limit = 11,
  offset = 0,
  sort = "newest",
  signal?: AbortSignal,
): Promise<Meeting[]> {
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    sort,
  });
  if (search) params.set("search", search);
  if (source) params.set("source", source);
  if (status) params.set("status", status);

  const response = await fetch(`/api/meetings?${params.toString()}`, {
    signal,
  });

  if (!response.ok) {
    throw await readError(response, "Cannot load meetings.");
  }

  return response.json();
}

export async function renameMeeting(
  meetingId: string,
  title: string,
): Promise<Meeting> {
  const response = await fetch(`/api/meetings/${meetingId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title }),
  });
  if (!response.ok) {
    throw await readError(response, "Could not rename the meeting.");
  }
  return response.json();
}

export async function deleteMeeting(meetingId: string): Promise<void> {
  const response = await fetch(`/api/meetings/${meetingId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    throw await readError(response, "Could not delete the meeting.");
  }
}

export async function finishMeeting(meetingId: string): Promise<Meeting> {
  const response = await fetch(`/api/meetings/${meetingId}/finish`, {
    method: "POST",
  });
  if (!response.ok) {
    throw await readError(response, "Could not finish the interrupted recording.");
  }
  return response.json();
}

export async function retryAudioConsolidation(
  meetingId: string,
): Promise<Meeting> {
  const response = await fetch(
    `/api/meetings/${meetingId}/retry-consolidation`,
    { method: "POST" },
  );
  if (!response.ok) {
    throw await readError(response, "Audio processing could not be completed.");
  }
  return response.json();
}

export async function uploadAudio(
  file: File
): Promise<{ id: string }> {
  const body = new FormData();

  body.append("file", file);

  const response = await fetch("/api/audio/upload", {
    method: "POST",
    body,
  });

  if (!response.ok) {
    throw await readError(response, "Upload failed.");
  }

  return response.json();
}