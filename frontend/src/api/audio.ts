import type { Meeting } from "../types/meeting";
import type { Transcript } from "./transcripts";
import { MeetingApiError } from "./meetings";

export interface AudioUploadMetadata {
  id: string;
  original_filename: string;
  format: string;
  codec: string;
  size_bytes: number;
  duration_seconds: number | null;
  sample_rate: number;
  channels: number;
}

export type UploadProgress = {
  loaded: number;
  total: number | null;
  percent: number | null;
};

export class UploadAbortedError extends Error {
  constructor() {
    super("Upload cancelled.");
    this.name = "UploadAbortedError";
  }
}

export function isUploadAbortedError(error: unknown): boolean {
  return (
    error instanceof UploadAbortedError ||
    (error instanceof DOMException && error.name === "AbortError")
  );
}

type UploadOptions = {
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  onTransferComplete?: () => void;
  signal?: AbortSignal;
};

function errorDetail(payload: unknown): string | null {
  if (
    payload &&
    typeof payload === "object" &&
    "detail" in payload &&
    typeof payload.detail === "string"
  ) {
    return payload.detail;
  }
  return null;
}

export function uploadAudioFile(
  file: File,
  options: UploadOptions,
): Promise<AudioUploadMetadata> {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(new UploadAbortedError());
      return;
    }

    const xhr = new XMLHttpRequest();
    const form = new FormData();
    // Backend route expects the multipart field named "file".
    form.append("file", file);

    let settled = false;

    const cleanup = () => {
      options.signal?.removeEventListener("abort", handleSignalAbort);
    };

    const handleSignalAbort = () => {
      if (!settled) {
        xhr.abort();
      }
    };

    options.signal?.addEventListener("abort", handleSignalAbort, { once: true });

    // Let the browser set the multipart boundary automatically.
    xhr.open("POST", "/api/audio/upload");
    xhr.setRequestHeader("Idempotency-Key", options.idempotencyKey);

    xhr.upload.onprogress = (event) => {
      if (!options.onProgress) {
        return;
      }
      const total =
        event.lengthComputable && event.total > 0 ? event.total : null;
      const percent = total !== null
        ? Math.min(100, Math.round((event.loaded / total) * 100))
        : null;
      options.onProgress({ loaded: event.loaded, total, percent });
    };

    xhr.upload.onload = () => {
      if (!settled) {
        options.onTransferComplete?.();
      }
    };

    xhr.onload = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();

      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as AudioUploadMetadata);
        } catch {
          reject(
            new MeetingApiError(
              "The server returned an unreadable upload response.",
              xhr.status,
              null,
            ),
          );
        }
        return;
      }

      let detail = "Upload failed.";
      try {
        detail = errorDetail(JSON.parse(xhr.responseText)) ?? detail;
      } catch {
        // Keep the generic upload error when the body is not JSON.
      }
      reject(
        new MeetingApiError(
          detail,
          xhr.status,
          xhr.getResponseHeader("Retry-After"),
        ),
      );
    };

    xhr.onerror = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(
        new MeetingApiError(
          "Upload interrupted. Check your connection.",
          0,
          null,
        ),
      );
    };

    xhr.onabort = () => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(new UploadAbortedError());
    };

    xhr.send(form);
  });
}

async function readJson<T>(response: Response, fallback: string): Promise<T> {
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    throw new MeetingApiError(
      errorDetail(payload) ?? fallback,
      response.status,
      response.headers.get("Retry-After"),
    );
  }
  return payload as T;
}

async function requestJson<T>(
  path: string,
  method = "GET",
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method });
  } catch {
    throw new MeetingApiError(
      "Could not reach the server. Check your connection.",
      0,
      null,
    );
  }
  return readJson<T>(response, "Request failed.");
}

export function transcribeMeeting(meetingId: string): Promise<Transcript> {
  return requestJson<Transcript>(
    `/api/meetings/${meetingId}/transcribe`,
    "POST",
  );
}

export function retryTranscription(meetingId: string): Promise<Transcript> {
  return requestJson<Transcript>(
    `/api/meetings/${meetingId}/retry-transcription`,
    "POST",
  );
}

export function getMeeting(meetingId: string): Promise<Meeting> {
  return requestJson<Meeting>(`/api/meetings/${meetingId}`);
}

export function getTranscript(meetingId: string): Promise<Transcript> {
  return requestJson<Transcript>(`/api/meetings/${meetingId}/transcript`);
}
