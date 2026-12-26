import type { Meeting } from "../types/meeting";

export async function historyList(): Promise<Meeting[]> {
  const response = await fetch("/api/meetings");

  if (!response.ok) {
    throw new Error("Cannot load meetings.");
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
    const data = await response.json().catch(() => null);

    throw new Error(
      typeof data?.detail === "string"
        ? data.detail
        : "Upload failed."
    );
  }

  return response.json();
}