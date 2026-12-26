export type EvidenceFinding = {
  text: string;
  evidence: number[];
};

export type TopicSummary = EvidenceFinding & {
  topic: string;
};

export type ActionItem = EvidenceFinding & {
  assignee: string;
  assignee_label: string | null;
  due: string | null;
  priority: "High" | "Medium" | "Low";
};

export type Commitment = EvidenceFinding & {
  speaker: string | null;
  due: string | null;
};

export type FinancialInsight = {
  description: string;
  amount: string | null;
  currency: string | null;
  frequency: string | null;
  status:
    | "Proposed"
    | "Approved"
    | "Spent"
    | "Estimated"
    | "Rejected"
    | "Unspecified";
  evidence: number[];
};

export type Decision = EvidenceFinding & {
  reasoning: string | null;
  alternatives: EvidenceFinding[];
};

export type SpeakerSuggestion = {
  name: string;
  segment: number;
};

export type MeetingInsights = {
  meeting_title: string | null;
  summary: TopicSummary[];
  actions: ActionItem[];
  commitments?: Commitment[];
  financial_insights?: FinancialInsight[];
  decisions: Decision[];
  risks: EvidenceFinding[];
  questions: EvidenceFinding[];
  speaker_suggestions?: SpeakerSuggestion[];
  stale?: boolean;
};

export type AnalysisStatus = {
  status: "idle" | "running" | "complete" | "failed";
  phase: string | null;
  chunks_done: number;
  chunks_total: number;
  progress: number;
  updated_at: string | null;
};

export type MeetingTask = {
  id: string;
  meeting_id: string;
  text: string;
  assignee: string;
  assignee_label: string | null;
  due: string | null;
  due_date: string | null;
  priority: "High" | "Medium" | "Low";
  completed: boolean;
  evidence: number[];
  origin: "ai" | "manual" | "transcript";
  created_at?: string | null;
  updated_at?: string | null;
  manually_modified?: boolean;
};

export type TaskSuggestion = {
  id: string;
  meeting_id: string;
  revision: string;
  text: string;
  assignee: string;
  assignee_label: string | null;
  due: string | null;
  due_date: string | null;
  priority: "High" | "Medium" | "Low";
  evidence: number[];
  status: "pending";
  created_at: string;
};

export type MeetingSpeaker = {
  label: string | null;
  name: string | null;
  segments: number;
  duration_ms: number;
  percentage: number;
  suggestion: SpeakerSuggestion | null;
  confirmed: boolean;
  task_count: number;
  suggestion_segment: number | null;
  suggestion_timestamp_ms: number | null;
  suggestion_dismissed: boolean;
};

export type TaskDraft = {
  text: string;
  assignee: string;
  assignee_label: string | null;
  due: string | null;
  due_date: string | null;
  priority: "High" | "Medium" | "Low";
  evidence: number[];
};

export type TaskPatch = Partial<TaskDraft> & {
  completed?: boolean;
};
