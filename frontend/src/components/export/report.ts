import type { Transcript } from "../../api/transcripts";
import type { MeetingInsights, MeetingTask } from "../../types/intelligence";
import type { Meeting } from "../../types/meeting";
import { formatDuration } from "../../utils/format";

export const sectionNames = {
  summary: "Executive summary",
  decisions: "Decisions",
  tasks: "Action items",
  risks: "Risks",
  questions: "Open questions",
  transcript: "Transcript",
};
export type Section = keyof typeof sectionNames;
export const sections = Object.keys(sectionNames) as Section[];
export type Format = "pdf" | "txt" | "md" | "json" | "csv";
export type Source = {
  meeting: Meeting;
  transcript: Transcript;
  insights?: MeetingInsights | null;
  tasks?: MeetingTask[];
};

export function counts({ insights, tasks, transcript }: Source): Record<Section, number> {
  return {
    summary: insights?.summary.length ?? 0,
    decisions: insights?.decisions.length ?? 0,
    tasks: tasks?.length ?? 0,
    risks: insights?.risks.length ?? 0,
    questions: insights?.questions.length ?? 0,
    transcript: transcript.segments.length || Number(!!transcript.text?.trim()),
  };
}

// Allowlist fields so sharing never includes original edits, raw ASR data or internal IDs.
export function buildReport(source: Source, selected: Section[]) {
  const { meeting, insights, tasks, transcript } = source;
  const has = (key: Section) => selected.includes(key);
  const includeNotes = selected.some(key => key !== "transcript" && key !== "tasks");
  const date = new Date(meeting.created_at);
  const time = Number.isNaN(date.getTime()) ? meeting.created_at :
    date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });
  return {
    title: meeting.title || "Meeting",
    date: meeting.created_at,
    dateLabel: time,
    duration_seconds: meeting.duration_seconds,
    stale: includeNotes && !!(insights?.stale || meeting.insights_stale),
    summary: has("summary") ? insights?.summary.map(({ topic, text }) => ({ topic, text })) : undefined,
    decisions: has("decisions") ? insights?.decisions.map(d => ({
      text: d.text, reasoning: d.reasoning, alternatives: d.alternatives?.map(a => a.text) ?? [],
    })) : undefined,
    tasks: has("tasks") ? tasks?.map(t => ({
      text: t.text, assignee: t.assignee || "Unassigned", priority: t.priority,
      due: t.due, due_date: t.due_date, completed: t.completed,
    })) : undefined,
    risks: has("risks") ? insights?.risks.map(r => r.text) : undefined,
    questions: has("questions") ? insights?.questions.map(q => q.text) : undefined,
    transcript: !has("transcript") ? undefined : transcript.segments.length ?
      transcript.segments.map(s => ({
        speaker: s.speaker || s.label || "Unknown speaker",
        start_ms: s.has_timing !== false && Number.isFinite(s.start) ? s.start : null,
        end_ms: s.has_timing !== false && Number.isFinite(s.end) ? s.end : null,
        text: s.text,
      })) : [{ speaker: "", start_ms: null, end_ms: null, text: transcript.text }],
  };
}
export type Report = ReturnType<typeof buildReport>;
export const staleWarning = "Saved AI notes may predate changes to the transcript.";
export const duration = (r: Report) => r.duration_seconds == null ? "" : formatDuration(r.duration_seconds);
export const stamp = (ms: number | null) => ms === null ? "" : formatDuration(ms / 1000);

type Item = { title?: string; text: string; detail?: string; done?: boolean };
export function blocks(report: Report): { key: Section; items: Item[] }[] {
  const groups: Record<Section, Item[] | undefined> = {
    summary: report.summary?.map(s => ({ title: s.topic, text: s.text })),
    decisions: report.decisions?.map(d => ({ text: d.text,
      detail: [d.reasoning, ...d.alternatives.map(a => "Alternative: " + a)].filter(Boolean).join("\n") })),
    tasks: report.tasks?.map(t => ({
      text: t.text, done: t.completed,
      detail: [t.assignee, t.priority + " priority", t.due_date || t.due ? "Due " + (t.due_date || t.due) : "No deadline"].join(" · "),
    })),
    risks: report.risks?.map(text => ({ text })),
    questions: report.questions?.map(text => ({ text })),
    transcript: report.transcript?.map(t => ({
      title: [stamp(t.start_ms), t.speaker].filter(Boolean).join("  "), text: t.text,
    })),
  };
  return sections.flatMap(key => {
    const items = groups[key];
    return items?.length ? [{ key, items }] : [];
  });
}

function notes(report: Report, markdown: boolean) {
  const clean = (value: string) => markdown
    ? value.replace(/[\\*_`[\]<>#|~]/g, "\\$&") : value;
  const lines = [(markdown ? "# " : "") + clean(report.title), "",
    [report.dateLabel, duration(report)].filter(Boolean).join(" · ")];
  if (report.stale) lines.push("", staleWarning);
  for (const { key, items } of blocks(report)) {
    lines.push("", (markdown ? "## " : "") + sectionNames[key], "");
    for (const item of items) {
      const state = item.done === undefined ? "" : markdown ?
        (item.done ? "[x] " : "[ ] ") : (item.done ? "Completed · " : "Pending · ");
      const heading = item.title ? (markdown ? "**" + clean(item.title) + "**" : item.title) + " — " : "";
      lines.push((key === "transcript" ? "" : "- ") + state + heading + clean(item.text));
      if (item.detail) lines.push("  " + clean(item.detail).replace(/\n/g, "\n  "));
      if (key === "transcript") lines.push("");
    }
  }
  return lines.join("\n").trimEnd() + "\n";
}

function csv(report: Report) {
  function cell(value: string | null) {
    const raw = value ?? "";
    // Keep formulas inert when opening user-entered cells in spreadsheet apps.
    const text = /^[\t\r\n]|^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + text.replace(/"/g, '""') + '"';
  }
  const rows = [
    ["Meeting", "Meeting date", "Task", "Assignee", "Due date", "Deadline", "Priority", "Status"],
    ...(report.tasks ?? []).map(t => [report.title, report.date, t.text, t.assignee, t.due_date,
      t.due, t.priority, t.completed ? "Completed" : "Pending"]),
  ];
  return rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

export function serialize(report: Report, format: Exclude<Format, "pdf">) {
  if (format === "json") return JSON.stringify(report, null, 2);
  if (format === "csv") return csv(report);
  return notes(report, format === "md");
}

export function filename(report: Report, format: Format) {
  const title = report.title.replace(/[^\p{L}\p{N}\p{M} _-]/gu, " ").replace(/\s+/g, " ").trim();
  return "Vox - " + (Array.from(title).slice(0, 70).join("") || "Meeting") + "." + format;
}

export function makeFile(report: Report, format: Exclude<Format, "pdf">) {
  const mime = { txt: "text/plain", json: "application/json", md: "text/markdown", csv: "text/csv" };
  return new File([format === "csv" ? "\uFEFF" : "", serialize(report, format)], filename(report, format),
    { type: mime[format] + ";charset=utf-8" });
}

export function download(file: File) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(file);
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  try { link.click(); }
  finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
