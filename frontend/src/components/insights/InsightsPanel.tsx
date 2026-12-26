import { useState } from "react";
import { Play } from "lucide-react";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import type { Transcript } from "../../api/transcripts";
import { formatDuration } from "../../utils/format";

type Finding = {
  text: string;
  evidence: number[];
};

type Action = Finding & {
  assignee: string;
  due: string | null;
  priority: "High" | "Medium" | "Low";
};

type Task = Action & {
  id: string;
  completed: boolean;
};

type Notes = {
  stale: boolean;
  summary: (Finding & {
    topic: string;
  })[];
  decisions: (Finding & {
    reasoning: string | null;
    alternatives: Finding[];
  })[];
  actions: Action[];
  risks: Finding[];
  questions: Finding[];
};

type Speaker = {
  label: string | null;
  name: string | null;
  percentage: number;
  duration_ms: number;
};

type Props = {
  id: string;
  segments: Transcript["segments"];
  onJump: (index: number) => void;
};

async function api<T>(
  url: string,
  method = "GET",
  body?: unknown
): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body
      ? { "Content-Type": "application/json" }
      : {},
    body: JSON.stringify(body),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new Error(
      typeof data?.detail === "string"
        ? data.detail
        : "Request failed"
    );
  }

  return data;
}

export default function InsightsPanel({
  id,
  segments,
  onJump,
}: Props) {
  const [tab, setTab] = useState("Notes");
  const cache = useQueryClient();
  const base = `/api/meetings/${id}`;

  const notes = useQuery({
    queryKey: ["insights", id],
    queryFn: async (): Promise<Notes | null> => {
      const response = await fetch(`${base}/insights`);

      if (response.status === 404) {
        return null;
      }

      if (!response.ok) {
        throw new Error("Could not load notes.");
      }

      return response.json();
    },
  });

  const tasks = useQuery({
    queryKey: ["tasks", id],
    queryFn: () => api<Task[]>(`${base}/tasks`),
  });

  const speakers = useQuery({
    queryKey: ["speakers", id],
    queryFn: () => api<Speaker[]>(`${base}/speakers`),
    enabled: tab === "Speakers",
  });

  const analyze = useMutation({
    mutationFn: () =>
      api<Notes>(`${base}/analyze`, "POST"),
    onSuccess: async () => {
      await Promise.all(
        ["insights", "tasks", "speakers"].map((key) =>
          cache.invalidateQueries({
            queryKey: [key, id],
          })
        )
      );
    },
  });

  const save = useMutation({
    mutationFn: ({
      text,
      task,
    }: {
      text: string;
      task?: Task;
    }) => {
      if (!task) {
        return api<Task>(
          `${base}/tasks`,
          "POST",
          { text }
        );
      }

      const { assignee, due, priority, completed } = task;

      return api<Task>(
        `${base}/tasks/${task.id}`,
        "PUT",
        {
          text,
          assignee,
          due,
          priority,
          completed,
        }
      );
    },
    onSuccess: () =>
      cache.invalidateQueries({
        queryKey: ["tasks", id],
      }),
  });

  function evidence(refs: number[]) {
    return refs.map((ref) => {
      const segment = segments[ref - 1];

      if (!segment) {
        return null;
      }
      if (segment.has_timing === false) {
        return (
          <span
            key={ref}
            className="mr-2 mt-2 inline-flex rounded-md bg-hover px-2 py-1 text-xs text-muted"
          >
            Untimed
          </span>
        );
      }

      return (
        <button
          key={ref}
          className="mr-2 mt-2 rounded-md bg-hover px-2 py-1 font-mono text-xs text-muted transition-colors hover:bg-ink hover:text-white"
          onClick={() => onJump(ref - 1)}
        >
          <Play size={12} fill="currentColor" aria-hidden="true" />
          {formatDuration(segment.start / 1000)}
        </button>
      );
    });
  }

  const data = notes.data;

  const current =
    tab === "Notes"
      ? notes
      : tab === "Tasks"
        ? tasks
        : speakers;

  return (
    <aside className="vox-meeting-panel vox-insights-panel">
      <nav className="mb-6 flex gap-6 border-b border-line">
        {["Notes", "Tasks", "Speakers"].map((name) => (
          <button
            key={name}
            onClick={() => setTab(name)}
            aria-pressed={tab === name}
            className="pb-3 text-sm font-medium text-muted aria-pressed:border-b-2 aria-pressed:border-ink aria-pressed:text-ink"
          >
            {name}
          </button>
        ))}
      </nav>

      {current.isPending && (
        <p role="status" className="text-muted">
          Loading…
        </p>
      )}

      {current.error && (
        <button
          className="btn-secondary"
          onClick={() => void current.refetch()}
        >
          {current.error.message} Retry
        </button>
      )}

      {analyze.error && (
        <p role="alert" className="mb-4 text-red-600">
          {analyze.error.message}
        </p>
      )}

      {tab === "Notes" && (
        <div className="space-y-6">
          {data?.stale && (
            <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Transcript changed. These notes may be outdated.
            </p>
          )}

          {(data === null || data?.stale) && (
            <button
              className="btn-primary w-full"
              disabled={analyze.isPending}
              onClick={() => analyze.mutate()}
            >
              {analyze.isPending
                ? "Analyzing meeting…"
                : data
                  ? "Update notes"
                  : "Generate AI notes"}
            </button>
          )}

          {data?.summary.map((item, index) => (
            <div key={index}>
              <h3 className="font-semibold">
                {item.topic}
              </h3>
              <p className="mt-2 leading-6 text-neutral-600">
                {item.text}
              </p>
              {evidence(item.evidence)}
            </div>
          ))}

          {data?.decisions.map((decision, index) => (
            <div
              key={index}
              className="border-t border-line pt-5"
            >
              <p className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">
                Decision
              </p>
              <h3 className="font-semibold">
                {decision.text}
              </h3>
              <p className="mt-2 text-neutral-600">
                {decision.reasoning}
              </p>
              {evidence(decision.evidence)}

              {decision.alternatives.map((item, i) => (
                <div
                  key={i}
                  className="mt-4 rounded-lg bg-canvas p-3"
                >
                  <p className="text-xs text-muted">
                    Alternative considered
                  </p>
                  <p className="mt-1">{item.text}</p>
                  {evidence(item.evidence)}
                </div>
              ))}
            </div>
          ))}

          {data &&
            Object.entries({
              Risks: data.risks,
              Questions: data.questions,
            }).map(([title, items]) =>
              items.length > 0 && (
                <div
                  key={title}
                  className="border-t border-line pt-5"
                >
                  <h3 className="mb-3 font-semibold">
                    {title}
                  </h3>
                  {items.map((item, index) => (
                    <div key={index} className="mb-4">
                      <p>{item.text}</p>
                      {evidence(item.evidence)}
                    </div>
                  ))}
                </div>
              )
            )}

          {data && (
            <button
              className="btn-secondary"
              onClick={() => setTab("Tasks")}
            >
              View checklist
            </button>
          )}
        </div>
      )}

      {tab === "Tasks" && (
        <div className="space-y-5">
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const text = String(
                new FormData(form).get("text") ?? ""
              ).trim();

              if (text) {
                save.mutate(
                  { text },
                  { onSuccess: () => form.reset() }
                );
              }
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-lg border border-line p-2"
              name="text"
              placeholder="Add a task"
              required
              disabled={save.isPending}
            />
            <button
              className="btn-primary"
              disabled={save.isPending}
            >
              Add
            </button>
          </form>

          {save.error && (
            <p role="alert" className="text-red-600">
              {save.error.message}
            </p>
          )}

          {tasks.data?.length === 0 && (
            <p className="text-sm text-muted">
              No action items yet.
            </p>
          )}

          {tasks.data?.map((task) => (
            <div
              key={task.id}
              className="border-t border-line pt-4"
            >
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 size-4 accent-ink"
                  checked={task.completed}
                  disabled={save.isPending}
                  onChange={(event) =>
                    save.mutate({
                      text: task.text,
                      task: {
                        ...task,
                        completed: event.target.checked,
                      },
                    })
                  }
                />
                <span
                  className={
                    task.completed
                      ? "text-muted line-through"
                      : "font-medium"
                  }
                >
                  {task.text}
                </span>
              </label>

              <p className="my-2 text-xs text-muted">
                {task.assignee} · {task.priority} ·{" "}
                {task.due ?? "No deadline"}
              </p>

              {evidence(task.evidence)}

              <button
                className="text-xs text-muted underline"
                disabled={save.isPending}
                onClick={() => {
                  const text = window
                    .prompt("Edit task", task.text)
                    ?.trim();

                  if (text && text !== task.text) {
                    save.mutate({ text, task });
                  }
                }}
              >
                Edit
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === "Speakers" &&
        speakers.data?.map((speaker) => (
          <div
            key={speaker.label ?? "unknown"}
            className="mb-6"
          >
            <div className="flex justify-between">
              <span className="font-medium">
                {speaker.name ?? "Unknown"}
              </span>
              <span className="text-sm text-muted">
                {formatDuration(speaker.duration_ms / 1000)}
                {" · "}
                {speaker.percentage}%
              </span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-hover">
              <div
                className="h-full rounded-full bg-ink transition-all"
                style={{
                  width: `${speaker.percentage}%`,
                }}
              />
            </div>
          </div>
        ))}
    </aside>
  );
}
