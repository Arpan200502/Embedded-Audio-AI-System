import { MeetingApiError } from "./meetings";

export interface Transcript {
  status: string;
  text: string;

  segments: {
    id: string;
    label?: string | null;
    confirmed?: boolean;
    start: number;
    end: number;
    speaker: string | null;
    text: string;
    confidence: number | null;
    words?: {
      text: string;
      start: number;
      end: number;
      confidence: number | null;
    }[];
    edited?: boolean;
    original_text?: string | null;
    original_speaker?: string | null;
    mean_word_confidence?: number | null;
    low_confidence_word_count?: number;
    review_recommended?: boolean;
    has_timing?: boolean;
  }[];
}

// Shared request handler for meeting-related endpoints.
export async function request<T>(
  path: string,
  method = "GET"
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/meetings/${path}`, { method });
  } catch {
    throw new MeetingApiError(
      "Could not reach the server. Check your connection.",
      0,
      null,
    );
  }

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);

    const detail =
      body &&
      typeof body === "object" &&
      "detail" in body &&
      typeof body.detail === "string"
        ? body.detail
        : "Request failed.";
    throw new MeetingApiError(
      detail,
      response.status,
      response.headers.get("Retry-After"),
    );
  }

  return response.json();
}

export function startTranscript(id: string) {
  return request<Transcript>(
    `${id}/transcribe`,
    "POST"
  );
}