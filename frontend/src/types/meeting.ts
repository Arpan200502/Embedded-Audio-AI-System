export interface Meeting {
  id: string;
  title: string;
  source: string;
  status: string;
  created_at: string;
  duration_seconds: number | null;
  updated_at?: string | null;
  has_transcript?: boolean;
  has_insights?: boolean;
  insights_stale?: boolean;
  speaker_count?: number;
  task_count?: number;
  completed_task_count?: number;
  pending_task_count?: number;
  audio_available?: boolean;
  can_resume?: boolean;
  can_analyze?: boolean;
  title_source?: "upload" | "ai" | "manual";
}