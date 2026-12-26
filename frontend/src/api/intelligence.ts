import type { Transcript } from "./transcripts";
import type {
  AnalysisStatus,
  MeetingInsights,
  MeetingSpeaker,
  MeetingTask,
  TaskDraft,
  TaskPatch,
  TaskSuggestion,
} from "../types/intelligence";

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfter: string | null;

  constructor(message: string, status: number, retryAfter: string | null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function isStaleTaskSuggestionError(
  error: unknown,
): error is ApiError {
  if (!(error instanceof ApiError) || error.status !== 409) {
    return false;
  }

  const detail = error.message.trim().toLowerCase().replace(/[.!]+$/, "");
  return (
    detail === "suggestions are outdated" ||
    detail === "suggestion is outdated"
  );
}

async function api<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined
      ? undefined
      : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const detail =
      payload &&
      typeof payload === "object" &&
      "detail" in payload &&
      typeof payload.detail === "string"
        ? payload.detail
        : "Request failed.";
    throw new ApiError(
      detail,
      response.status,
      response.headers.get("Retry-After"),
    );
  }

  return payload as T;
}

function normalizeInsights(insights: MeetingInsights): MeetingInsights {
  return {
    ...insights,
    summary: insights.summary ?? [],
    actions: insights.actions ?? [],
    commitments: insights.commitments ?? [],
    financial_insights: insights.financial_insights ?? [],
    decisions: insights.decisions ?? [],
    risks: insights.risks ?? [],
    questions: insights.questions ?? [],
    speaker_suggestions: insights.speaker_suggestions ?? [],
    stale: insights.stale ?? false,
  };
}

function meetingPath(meetingId: string, suffix: string) {
  return `/api/meetings/${meetingId}/${suffix}`;
}

export async function getMeetingInsights(
  meetingId: string,
): Promise<MeetingInsights | null> {
  let insights: MeetingInsights;
  try {
    insights = await api<MeetingInsights>(
      meetingPath(meetingId, "insights"),
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }

  return normalizeInsights(insights);
}

export function analyzeMeeting(
  meetingId: string,
  force: boolean,
): Promise<MeetingInsights> {
  return api<MeetingInsights>(
    `${meetingPath(meetingId, "analyze")}?force=${String(force)}`,
    "POST",
  ).then(normalizeInsights);
}

export function getAnalysisStatus(
  meetingId: string,
): Promise<AnalysisStatus> {
  return api<AnalysisStatus>(meetingPath(meetingId, "analysis-status"));
}

export function getMeetingTasks(
  meetingId: string,
): Promise<MeetingTask[]> {
  return api<MeetingTask[]>(meetingPath(meetingId, "tasks"));
}

export function getTaskSuggestions(
  meetingId: string,
): Promise<TaskSuggestion[]> {
  return api<TaskSuggestion[]>(meetingPath(meetingId, "task-suggestions"));
}

export function acceptTaskSuggestion(
  meetingId: string,
  suggestionId: string,
): Promise<MeetingTask> {
  return api<MeetingTask>(
    meetingPath(meetingId, `task-suggestions/${suggestionId}/accept`),
    "POST",
  );
}

export function dismissTaskSuggestion(
  meetingId: string,
  suggestionId: string,
): Promise<{ status: string }> {
  return api<{ status: string }>(
    meetingPath(meetingId, `task-suggestions/${suggestionId}/dismiss`),
    "POST",
  );
}

export function createMeetingTask(
  meetingId: string,
  task: TaskDraft & { segment_id?: string; origin?: "transcript" },
): Promise<MeetingTask> {
  return api<MeetingTask>(meetingPath(meetingId, "tasks"), "POST", task);
}

export function updateMeetingTask(
  meetingId: string,
  taskId: string,
  changes: TaskPatch,
): Promise<MeetingTask> {
  return api<MeetingTask>(
    meetingPath(meetingId, `tasks/${taskId}`),
    "PATCH",
    changes,
  );
}

export function getMeetingSpeakers(
  meetingId: string,
): Promise<MeetingSpeaker[]> {
  return api<MeetingSpeaker[]>(meetingPath(meetingId, "speakers"));
}

export function confirmSpeaker(
  meetingId: string,
  label: string,
  name: string,
): Promise<Transcript> {
  return api<Transcript>(
    meetingPath(meetingId, "speakers"),
    "PUT",
    { label, name },
  );
}

export function dismissSpeakerSuggestion(
  meetingId: string,
  label: string,
): Promise<MeetingSpeaker[]> {
  return api<MeetingSpeaker[]>(
    meetingPath(meetingId, "speakers/dismiss"),
    "POST",
    { label },
  );
}

export function changeTranscript(id: string, segmentId: string, text: string | null) {
  const path = meetingPath(id, "segments/" + encodeURIComponent(segmentId));
  return text === null
    ? api<Transcript>(path + "/restore", "POST", { text: true, speaker: false })
    : api<Transcript>(path, "PATCH", { text });
}

export function askVox(id: string, question: string) {
  return api<{ answer: string; partial: boolean }>(meetingPath(id, "ask"), "POST", { question });
}

export function mergeSpeakers(id: string, source: string, target: string) {
  return api<MeetingSpeaker[]>(meetingPath(id, "speakers/merge"), "POST", {
    source_label: source, target_label: target,
  });
}

export function assignSpeaker(id: string, segmentId: string, label: string | null) {
  const path = meetingPath(id, "segments/" + encodeURIComponent(segmentId));
  return label === null
    ? api<Transcript>(path + "/restore", "POST", { speaker: true, text: false })
    : api<Transcript>(path, "PATCH", { speaker: label });
}
