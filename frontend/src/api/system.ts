export interface SystemStatus {
  backend_available: boolean;
  database_available: boolean;
  assemblyai_configured: boolean;
  groq_configured: boolean;
  ffmpeg_available: boolean;
  ffprobe_available: boolean;
  supported_upload_formats: string[];
  max_upload_size_mb: number;
  max_recording_duration_minutes: number;
  confidence_threshold: number;
}

export async function getSystemStatus(
  signal?: AbortSignal,
): Promise<SystemStatus> {
  const response = await fetch("/api/system/status", { signal });
  if (!response.ok) {
    throw new Error("Could not load recording limits.");
  }
  return response.json() as Promise<SystemStatus>;
}
