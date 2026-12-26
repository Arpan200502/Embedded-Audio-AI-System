import { voxMotion } from "../../config/motion";
import { useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  FileText,
  ListChecks,
  MessageCircle,
  Sparkles,
  Users,
} from "lucide-react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useAppearance } from "../../hooks/appearance";
import {
  analyzeMeeting,
  createMeetingTask,
  getAnalysisStatus,
  getMeetingInsights,
  getMeetingSpeakers,
  getMeetingTasks,
  getTaskSuggestions,
  isStaleTaskSuggestionError,
  updateMeetingTask,
} from "../../api/intelligence";
import type { Transcript } from "../../api/transcripts";
import type {
  MeetingInsights,
  MeetingTask,
  TaskDraft,
  TaskPatch,
} from "../../types/intelligence";
import IntelligenceTab from "./IntelligenceTab";
import AskVox from "./AskVox";
import NotesTab from "./NotesTab";
import SpeakersTab from "./SpeakersTab";
import TaskEditorDialog from "./TaskEditorDialog";
import TasksTab from "./TasksTab";

type TabName = "Notes" | "Insights" | "Tasks" | "Speakers" | "Chat";
type TaskMutation = {
  taskId: string;
  changes: TaskPatch;
};
type TaskEditorState = {
  task: MeetingTask | null;
  initial: TaskDraft;
};

const tabs: {
  name: TabName;
  icon: typeof FileText;
}[] = [
  { name: "Notes", icon: FileText },
  { name: "Insights", icon: Sparkles },
  { name: "Tasks", icon: ListChecks },
  { name: "Speakers", icon: Users },
  { name: "Chat", icon: MessageCircle },
];

const newTaskDraft: TaskDraft = {
  text: "",
  assignee: "Unassigned",
  assignee_label: null,
  due: null,
  due_date: null,
  priority: "Medium",
  evidence: [],
};

function normalizeInsights(
  data: MeetingInsights,
): MeetingInsights {
  return {
    ...data,
    summary: data.summary ?? [],
    actions: data.actions ?? [],
    commitments: data.commitments ?? [],
    financial_insights: data.financial_insights ?? [],
    decisions: data.decisions ?? [],
    risks: data.risks ?? [],
    questions: data.questions ?? [],
    speaker_suggestions: data.speaker_suggestions ?? [],
    stale: data.stale ?? false,
  };
}

function scrollWithin(
  root: HTMLDivElement,
  target: HTMLElement,
  reduceMotion: boolean,
) {
  const rootBounds = root.getBoundingClientRect();
  const targetBounds = target.getBoundingClientRect();
  root.scrollTo({
    top:
      root.scrollTop +
      targetBounds.top -
      rootBounds.top -
      Math.max(12, (root.clientHeight - targetBounds.height) / 5),
    behavior: reduceMotion ? "auto" : "smooth",
  });
}

export default function InsightsPanel({
  id,
  segments,
  meetingTitle,
  onJump,
}: {
  id: string;
  segments: Transcript["segments"];
  meetingTitle: string;
  onJump: (reference: number) => void;
}) {
  const cache = useQueryClient();
  const reduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const motionDisabled = reduceMotion || preferences.reduceMotion;
  const [tab, setTab] = useState<TabName>("Notes");
  const [editor, setEditor] = useState<TaskEditorState | null>(null);
  const [staleSuggestionsFor, setStaleSuggestionsFor] = useState<string | null>(
    null,
  );
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const intelligenceScroll = useRef<HTMLDivElement>(null);
  const insightsKey = ["insights", id];
  const tasksKey = ["tasks", id];
  const suggestionsKey = ["task-suggestions", id] as const;

  const insights = useQuery({
    queryKey: insightsKey,
    queryFn: () => getMeetingInsights(id),
    staleTime: 30_000,
    retry: false,
  });

  const tasks = useQuery({
    queryKey: tasksKey,
    queryFn: () => getMeetingTasks(id),
    staleTime: 30_000,
    retry: false,
  });

  const suggestions = useQuery({
    queryKey: suggestionsKey,
    queryFn: () => getTaskSuggestions(id),
    enabled:
      tab === "Insights" &&
      staleSuggestionsFor !== id &&
      !isStaleTaskSuggestionError(
        cache.getQueryState(suggestionsKey)?.error,
      ),
    staleTime: 10_000,
    retry: false,
  });

  const speakers = useQuery({
    queryKey: ["speakers", id],
    queryFn: () => getMeetingSpeakers(id),
    enabled: tab === "Insights" || tab === "Speakers",
    staleTime: 30_000,
    retry: false,
  });

  const analyze = useMutation({
    mutationFn: (force: boolean) => analyzeMeeting(id, force),
    onSuccess: async (data) => {
      setStaleSuggestionsFor(null);
      await cache.resetQueries({
        queryKey: suggestionsKey,
        exact: true,
      });
      cache.setQueryData<MeetingInsights | null>(
        insightsKey,
        normalizeInsights(data),
      );
      await Promise.all([
        cache.invalidateQueries({ queryKey: insightsKey }),
        cache.invalidateQueries({ queryKey: tasksKey }),
        cache.invalidateQueries({ queryKey: suggestionsKey }),
        cache.invalidateQueries({ queryKey: ["meeting", id] }),
        cache.invalidateQueries({ queryKey: ["speakers", id] }),
        cache.invalidateQueries({ queryKey: ["meetings"] }),
        cache.invalidateQueries({ queryKey: ["task-stats"] }),
      ]);
    },
    onSettled: () =>
      cache.invalidateQueries({ queryKey: ["analysis-status", id] }),
  });

  const analysisStatus = useQuery({
    queryKey: ["analysis-status", id],
    queryFn: () => getAnalysisStatus(id),
    staleTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: (query) =>
      analyze.isPending || query.state.data?.status === "running"
        ? 1400
        : false,
  });

  const invalidateTaskRelated = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: tasksKey }),
      cache.invalidateQueries({ queryKey: ["meeting", id] }),
      cache.invalidateQueries({ queryKey: ["speakers", id] }),
      cache.invalidateQueries({ queryKey: ["meetings"] }),
      cache.invalidateQueries({ queryKey: ["task-stats"] }),
    ]);
  };

  const updateTask = useMutation({
    mutationFn: ({ taskId, changes }: TaskMutation) =>
      updateMeetingTask(id, taskId, changes),
    onMutate: async ({ taskId, changes }) => {
      await cache.cancelQueries({ queryKey: tasksKey });
      const previous = cache.getQueryData<MeetingTask[]>(tasksKey);
      cache.setQueryData<MeetingTask[]>(tasksKey, (current) =>
        current?.map((task) =>
          task.id === taskId ? { ...task, ...changes } : task,
        ),
      );
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        cache.setQueryData(tasksKey, context.previous);
      }
    },
    onSuccess: (updated) => {
      cache.setQueryData<MeetingTask[]>(tasksKey, (current) =>
        current?.map((task) => task.id === updated.id ? updated : task),
      );
    },
    onSettled: invalidateTaskRelated,
  });

  const createTask = useMutation({
    mutationFn: (draft: TaskDraft) => createMeetingTask(id, draft),
    onSuccess: (created) => {
      cache.setQueryData<MeetingTask[]>(tasksKey, (current) =>
        current?.some((task) => task.id === created.id)
          ? current
          : [...(current ?? []), created],
      );
    },
    onSettled: invalidateTaskRelated,
  });

  const analysisBusy =
    analyze.isPending || analysisStatus.data?.status === "running";

  function runAnalysis() {
    if (!analysisBusy) {
      analyze.mutate(!!insights.data);
    }
  }

  function openCreateTask(initial: TaskDraft = newTaskDraft) {
    createTask.reset();
    updateTask.reset();
    setEditor({
      task: null,
      initial: { ...newTaskDraft, ...initial },
    });
  }

  function openEditTask(task: MeetingTask) {
    createTask.reset();
    updateTask.reset();
    setEditor({ task, initial: newTaskDraft });
  }

  async function saveTask(draft: TaskDraft) {
    if (!editor) {
      return;
    }
    try {
      if (editor.task) {
        await updateTask.mutateAsync({
          taskId: editor.task.id,
          changes: draft,
        });
      } else {
        await createTask.mutateAsync(draft);
      }
      setEditor(null);
    } catch {
      // The dialog keeps the form open and displays the mutation error.
    }
  }

  function scrollToSection(section: string) {
    const root = intelligenceScroll.current;
    const target = document.getElementById(`insight-${section}`);
    if (!root || !target || !root.contains(target)) {
      return;
    }
    const details = target.querySelector("details");
    if (details && !details.open) {
      details.open = true;
    }
    window.requestAnimationFrame(() =>
      scrollWithin(root, target, motionDisabled),
    );
  }

  function scrollToTask(taskId: string) {
    const root = intelligenceScroll.current;
    if (!root) {
      return;
    }
    const target = Array.from(
      root.querySelectorAll<HTMLElement>("[data-task-id]"),
    ).find((item) => item.dataset.taskId === taskId);
    if (!target) {
      scrollToSection("next-steps");
      return;
    }
    const details = target.closest("details");
    if (details && !details.open) {
      details.open = true;
    }
    window.requestAnimationFrame(() =>
      scrollWithin(root, target, motionDisabled),
    );
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const currentIndex = tabs.findIndex((item) => item.name === tab);
    let nextIndex: number;
    if (event.key === "ArrowRight") {
      nextIndex = (currentIndex + 1) % tabs.length;
    } else if (event.key === "ArrowLeft") {
      nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    } else if (event.key === "Home") {
      nextIndex = 0;
    } else if (event.key === "End") {
      nextIndex = tabs.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    setTab(tabs[nextIndex].name);
    tabButtons.current[nextIndex]?.focus();
  }

  const analysisError = analyze.error instanceof Error
    ? analyze.error
    : null;
  const taskError = updateTask.error instanceof Error
    ? updateTask.error.message
    : createTask.error instanceof Error
      ? createTask.error.message
      : null;
  const editorError = editor?.task
    ? updateTask.error?.message ?? null
    : createTask.error?.message ?? null;

  return (
    <aside className="vox-meeting-panel vox-insights-panel">
      <nav
        className="vox-intelligence-tabs"
        role="tablist"
        aria-label="Meeting workspace"
      >
        {tabs.map(({ name, icon: Icon }, index) => (
          <button
            key={name}
            ref={(element) => {
              tabButtons.current[index] = element;
            }}
            id={`meeting-tab-${name.toLowerCase()}`}
            type="button"
            role="tab"
            aria-selected={tab === name}
            aria-controls={`meeting-panel-${name.toLowerCase()}`}
            tabIndex={tab === name ? 0 : -1}
            className="vox-intelligence-tab-button"
            onClick={() => setTab(name)}
            onKeyDown={handleTabKeyDown}
          >
            {tab === name && (
              <motion.span
                className="vox-tab-indicator"
                layoutId="meeting-intelligence-tab-indicator"
                transition={motionDisabled ? { duration: 0 } : voxMotion.tab}
              />
            )}
            <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>{name}</span>
          </button>
        ))}
      </nav>

      <div
        id="meeting-panel-notes"
        className="vox-intel-tab-content"
        role="tabpanel"
        aria-labelledby="meeting-tab-notes"
        hidden={tab !== "Notes"}
      >
        <NotesTab
          insights={insights.data ?? null}
          meetingTitle={meetingTitle}
          loading={insights.isPending}
          loadError={insights.error}
          analysisPending={analysisBusy}
          analysisError={analysisError}
          analysisStatus={analysisStatus.data}
          segments={segments}
          onGenerate={runAnalysis}
          onRetryLoad={() => void insights.refetch()}
          onSwitchTab={setTab}
          onJump={onJump}
        />
      </div>

      <div
        id="meeting-panel-insights"
        className="vox-intel-tab-content"
        role="tabpanel"
        aria-labelledby="meeting-tab-insights"
        hidden={tab !== "Insights"}
        ref={intelligenceScroll}
      >
        <IntelligenceTab
          meetingTitle={meetingTitle}
          meetingId={id}
          insights={insights.data ?? null}
          tasks={tasks.data}
          tasksLoading={tasks.isPending}
          tasksError={tasks.error}
          taskBusy={updateTask.isPending || createTask.isPending}
          taskError={taskError}
          suggestions={suggestions.data}
          suggestionsLoading={suggestions.isPending}
          suggestionsError={suggestions.error}
          analysisPending={analysisBusy}
          analysisError={analysisError}
          analysisStatus={analysisStatus.data}
          segments={segments}
          onScrollTo={scrollToSection}
          onScrollToTask={scrollToTask}
          onSwitchTasks={() => setTab("Tasks")}
          onAnalyze={runAnalysis}
          onRetryTasks={() => void tasks.refetch()}
          onRetrySuggestions={() => void suggestions.refetch()}
          onStaleSuggestions={() => setStaleSuggestionsFor(id)}
          onEditTask={openEditTask}
          onCreateTask={openCreateTask}
          onToggleTask={(task, completed) =>
            updateTask.mutate({
              taskId: task.id,
              changes: { completed },
            })
          }
          onJump={onJump}
        />
      </div>

      <div
        id="meeting-panel-tasks"
        className="vox-intel-tab-content"
        role="tabpanel"
        aria-labelledby="meeting-tab-tasks"
        hidden={tab !== "Tasks"}
      >
        <TasksTab
          tasks={tasks.data}
          loading={tasks.isPending}
          loadError={tasks.error}
          taskBusy={updateTask.isPending || createTask.isPending}
          taskError={taskError}
          segments={segments}
          onRetry={() => void tasks.refetch()}
          onCreate={() => openCreateTask()}
          onEdit={openEditTask}
          onToggle={(task, completed) =>
            updateTask.mutate({
              taskId: task.id,
              changes: { completed },
            })
          }
          onJump={onJump}
        />
      </div>

      <div
        id="meeting-panel-speakers"
        className="vox-intel-tab-content"
        role="tabpanel"
        aria-labelledby="meeting-tab-speakers"
        hidden={tab !== "Speakers"}
      >
        <SpeakersTab
          speakers={speakers.data}
          loading={speakers.isPending}
          error={speakers.error}
          segments={segments}
          onRetry={() => void speakers.refetch()}
          onJump={onJump}
        />
      </div>

      <div
        id="meeting-panel-chat"
        className="vox-intel-tab-content"
        role="tabpanel"
        aria-labelledby="meeting-tab-chat"
        hidden={tab !== "Chat"}
      >
        <AskVox key={id} meetingId={id} active={tab === "Chat"} />
      </div>

      <TaskEditorDialog
        open={editor !== null}
        task={editor?.task ?? null}
        initial={editor?.initial ?? null}
        saving={updateTask.isPending || createTask.isPending}
        error={editorError}
        onClose={() => setEditor(null)}
        onSave={saveTask}
      />

      {analysisStatus.error && (
        <span className="sr-only" role="status">
          Analysis progress is unavailable.
        </span>
      )}
    </aside>
  );
}
