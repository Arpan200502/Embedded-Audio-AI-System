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
  const response = await fetch(
    `/api/meetings/${path}`,
    { method }
  );

  if (!response.ok) {
    const body = await response.json().catch(() => null);

    throw new Error(
      typeof body?.detail === "string"
        ? body.detail
        : "Request failed."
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