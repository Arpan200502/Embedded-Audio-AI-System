import { useSpeakers } from "../speakers/directory";
import { Owner } from "../speakers/SpeakerAvatar";
import { useState } from "react";
import type { ReactNode } from "react";
import {
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  Copy,
  DollarSign,
  GitBranch,
  ListChecks,
  TriangleAlert,
} from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import type {
  AnalysisStatus,
  Commitment,
  EvidenceFinding,
  FinancialInsight,
  MeetingInsights,
  MeetingTask,
  TaskDraft,
  TaskSuggestion as TaskSuggestionData,
} from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import ActionChecklist from "./ActionChecklist";
import AnalysisActivity from "./AnalysisActivity";
import EvidenceChip from "./EvidenceChip";
import TaskSuggestions from "./TaskSuggestions";

type SectionProps = {
  id: string;
  title: string;
  icon?: ReactNode;
  count?: number;
  children: ReactNode;
};

function InsightSection({
  id,
  title,
  icon,
  count,
  children,
}: SectionProps) {
  return (
    <section id={`insight-${id}`} className="vox-insight-section">
      <details open>
        <summary>
          <span className="vox-section-title">
            {icon}
            {title}
          </span>
          <span className="vox-section-summary">
            {count !== undefined && <span>{count}</span>}
            <ChevronDown size={15} aria-hidden="true" />
          </span>
        </summary>
        <div className="vox-insight-section-body">{children}</div>
      </details>
    </section>
  );
}

type AttentionItem = {
  key: string;
  label: string;
  count: number;
  target?: string;
  taskId?: string;
  evidence?: number;
  stale?: boolean;
};

function localDateKey() {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

function attentionItems(
  tasks: MeetingTask[],
  suggestions: TaskSuggestionData[],
  stale: boolean,
  segments: Transcript["segments"],
): AttentionItem[] {
  const pending = tasks.filter((task) => !task.completed);
  const noAssignee = pending.filter(
    (task) => !task.assignee || task.assignee.toLowerCase() === "unassigned",
  );
  const noDeadline = pending.filter(
    (task) => !task.due && !task.due_date,
  );
  const today = localDateKey();
  const overdue = pending.filter(
    (task) => !!task.due_date && task.due_date < today,
  );
  const highPriority = pending.filter((task) => task.priority === "High");
  const lowConfidence = segments
    .map((segment, index) => ({ segment, reference: index + 1 }))
    .filter(({ segment }) => segment.review_recommended);
  const items: AttentionItem[] = [];

  if (noAssignee.length) {
    items.push({
      key: "unassigned",
      label: "Pending tasks without an assignee",
      count: noAssignee.length,
      taskId: noAssignee[0].id,
    });
  }
  if (noDeadline.length) {
    items.push({
      key: "no-deadline",
      label: "Pending tasks without a deadline",
      count: noDeadline.length,
      taskId: noDeadline[0].id,
    });
  }
  if (overdue.length) {
    items.push({
      key: "overdue",
      label: "Overdue tasks",
      count: overdue.length,
      taskId: overdue[0].id,
    });
  }
  if (highPriority.length) {
    items.push({
      key: "high-priority",
      label: "High-priority pending tasks",
      count: highPriority.length,
      taskId: highPriority[0].id,
    });
  }
  if (suggestions.length) {
    items.push({
      key: "suggestions",
      label: "AI task suggestions to review",
      count: suggestions.length,
      target: "suggestions",
    });
  }
  if (stale) {
    items.push({
      key: "stale",
      label: "Insights are out of date",
      count: 1,
      stale: true,
    });
  }
  if (lowConfidence.length) {
    items.push({
      key: "confidence",
      label: "Low-confidence transcript segments",
      count: lowConfidence.length,
      evidence: lowConfidence[0].reference,
    });
  }
  return items;
}

function financialValue(insight: FinancialInsight) {
  const amount = insight.amount?.trim() ?? "";
  const currency = insight.currency?.trim() ?? "";
  const containsCurrency =
    !!currency &&
    (amount.toLocaleLowerCase().includes(currency.toLocaleLowerCase()) ||
      /[₹$€£¥]/u.test(amount));
  const value = [
    amount,
    currency && !containsCurrency ? currency : "",
    insight.frequency,
  ]
    .filter((part) => part?.trim())
    .join(" · ");
  return value || "Amount not specified";
}

function resolveCommitmentSpeaker(
  commitment: Commitment,
  speakers: ReturnType<typeof useSpeakers>["identities"],
) {
  if (!commitment.speaker) {
    return { name: "Unassigned", label: null as string | null };
  }
  const known = speakers.get(commitment.speaker);
  return {
    name: known?.name || commitment.speaker,
    label: known?.label ?? null,
  };
}

function taskFromFinding(item: EvidenceFinding): TaskDraft {
  return {
    text: item.text,
    assignee: "Unassigned",
    assignee_label: null,
    due: null,
    due_date: null,
    priority: "Medium",
    evidence: item.evidence,
  };
}

type Props = {
  meetingTitle: string;
  meetingId: string;
  insights: MeetingInsights | null;
  tasks: MeetingTask[] | undefined;
  tasksLoading: boolean;
  tasksError: Error | null;
  taskBusy: boolean;
  taskError: string | null;
  suggestions: TaskSuggestionData[] | undefined;
  suggestionsLoading: boolean;
  suggestionsError: Error | null;
  analysisPending: boolean;
  analysisError: Error | null;
  analysisStatus: AnalysisStatus | undefined;
  segments: Transcript["segments"];
  onScrollTo: (section: string) => void;
  onScrollToTask: (taskId: string) => void;
  onSwitchTasks: () => void;
  onAnalyze: () => void;
  onRetryTasks: () => void;
  onRetrySuggestions: () => void;
  onStaleSuggestions: () => void;
  onEditTask: (task: MeetingTask) => void;
  onCreateTask: (task: TaskDraft) => void;
  onToggleTask: (task: MeetingTask, completed: boolean) => void;
  onJump: (reference: number) => void;
};

export default function IntelligenceTab({
  meetingTitle,
  meetingId,
  insights,
  tasks,
  tasksLoading,
  tasksError,
  taskBusy,
  taskError,
  suggestions,
  suggestionsLoading,
  suggestionsError,
  analysisPending,
  analysisError,
  analysisStatus,
  segments,
  onScrollTo,
  onScrollToTask,
  onSwitchTasks,
  onAnalyze,
  onRetryTasks,
  onRetrySuggestions,
  onStaleSuggestions,
  onEditTask,
  onCreateTask,
  onToggleTask,
  onJump,
}: Props) {
  const { identities: speakers } = useSpeakers();
  const [copiedQuestion, setCopiedQuestion] = useState<number | null>(null);
  const data = insights;
  const tasksReady = tasks !== undefined;
  const pendingSuggestions = suggestions ?? [];
  const attention = attentionItems(
    tasks ?? [],
    pendingSuggestions,
    !!data?.stale,
    segments,
  );
  const pendingCount = tasks?.filter((task) => !task.completed).length ?? 0;

  function jumpToSection(section: string) {
    onScrollTo(section);
  }

  function jumpToTask(taskId: string) {
    onScrollToTask(taskId);
  }

  async function copyQuestion(text: string, index: number) {
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(text);
      setCopiedQuestion(index);
      window.setTimeout(() => setCopiedQuestion(null), 1800);
    } catch {
      setCopiedQuestion(-1);
      window.setTimeout(() => setCopiedQuestion(null), 2200);
    }
  }

  function createCommitmentTask(commitment: Commitment) {
    const owner = resolveCommitmentSpeaker(commitment, speakers);
    onCreateTask({
      text: commitment.text,
      assignee: owner.name,
      assignee_label: owner.label,
      due: commitment.due,
      due_date: null,
      priority: "Medium",
      evidence: commitment.evidence,
    });
  }

  if (!data) {
    return (
      <div className="vox-empty-tab">
        <AnalysisActivity
          pending={analysisPending}
          hasInsights={false}
          status={analysisStatus}
          error={analysisError}
          onRetry={onAnalyze}
        />
        {!analysisPending && (
          <div className="vox-intelligence-empty">
            <ListChecks size={24} aria-hidden="true" />
            <h2>Meeting insights are not ready</h2>
            <p>
              Generate insights from the completed transcript to review
              decisions, tasks, and follow-ups.
            </p>
            <Button
              variant="primary"
              disabled={analysisPending}
              onClick={onAnalyze}
            >
              Generate insights
            </Button>
          </div>
        )}
        {analysisPending && (
          <div className="vox-tab-skeleton">
            <Skeleton className="h-16 rounded-xl" />
            <Skeleton className="h-20 rounded-xl" />
            <LoadingSpinner label="Preparing meeting intelligence…" />
          </div>
        )}
      </div>
    );
  }

  const taskCount = tasksReady ? tasks.length : null;
  const overviewCounts: {
    label: string;
    count: number;
    target: string;
  }[] = [];
  if (taskCount !== null) {
    overviewCounts.unshift({
      label: "Tasks",
      count: taskCount,
      target: "next-steps",
    });
  }
  if (data.decisions.length) {
    overviewCounts.push({
      label: "Decisions",
      count: data.decisions.length,
      target: "decisions",
    });
  }
  if (data.risks.length) {
    overviewCounts.push({
      label: "Risks",
      count: data.risks.length,
      target: "risks",
    });
  }
  if (data.questions.length) {
    overviewCounts.push({
      label: "Questions",
      count: data.questions.length,
      target: "questions",
    });
  }

  return (
    <div className="vox-intelligence-tab">
      <header className="vox-intelligence-toolbar">
        <div>
          <span className="vox-eyebrow">Meeting intelligence</span>
          <h2>{data.meeting_title || meetingTitle}</h2>
        </div>
        <Button
          variant="secondary"
          size="small"
          disabled={analysisPending}
          onClick={onAnalyze}
        >
          {analysisPending ? "Updating…" : "Regenerate"}
        </Button>
      </header>

      <AnalysisActivity
        pending={analysisPending}
        hasInsights
        status={analysisStatus}
        error={analysisError}
        onRetry={onAnalyze}
      />

      {data.stale && (
        <div className="vox-stale-notice" role="status">
          Transcript updated. Your AI notes may be outdated.
          <Button
            variant="secondary"
            size="small"
            disabled={analysisPending}
            onClick={onAnalyze}
          >
            Update insights
          </Button>
        </div>
      )}

      <section id="insight-overview" className="vox-overview">
        <div className="vox-overview-heading">
          <span className="vox-eyebrow">Overview</span>
          <span className="vox-overview-title">Meeting snapshot</span>
        </div>
        <div className="vox-overview-counts" aria-label="Meeting insight counts">
          {overviewCounts.map((item) => (
            <button
              type="button"
              key={item.label}
              onClick={() => jumpToSection(item.target)}
            >
              <strong>{item.count}</strong>
              <span>{item.label}</span>
            </button>
          ))}
          {!!pendingSuggestions.length && (
            <button
              type="button"
              className="vox-overview-suggestion-count"
              onClick={() => jumpToSection("suggestions")}
            >
              <strong>{pendingSuggestions.length}</strong>
              <span>Suggestions</span>
            </button>
          )}
        </div>
      </section>

      {!!attention.length && (
        <InsightSection
          id="attention"
          title="Needs attention"
          icon={<TriangleAlert size={16} aria-hidden="true" />}
          count={attention.length}
        >
          <div className="vox-attention-list">
            {attention.map((item) => (
              <div className="vox-attention-item" key={item.key}>
                <span className="vox-attention-dot" aria-hidden="true" />
                <span>{item.label}</span>
                <strong>{item.count}</strong>
                {item.evidence ? (
                  <EvidenceChip
                    evidence={[item.evidence]}
                    segments={segments}
                    onJump={onJump}
                  />
                ) : (
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => {
                      if (item.stale) {
                        onAnalyze();
                      } else if (item.taskId) {
                        jumpToTask(item.taskId);
                      } else {
                        jumpToSection(item.target ?? "next-steps");
                      }
                    }}
                  >
                    {item.stale ? "Update" : "Review"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </InsightSection>
      )}

      {(suggestionsLoading ||
        suggestionsError ||
        !!pendingSuggestions.length) && (
        <InsightSection
          id="suggestions"
          title="Suggested tasks"
          icon={<ClipboardCheck size={16} aria-hidden="true" />}
          count={pendingSuggestions.length}
        >
          <TaskSuggestions
            meetingId={meetingId}
            suggestions={suggestions}
            loading={suggestionsLoading}
            error={suggestionsError}
            segments={segments}
            onJump={onJump}
            onRetry={onRetrySuggestions}
            onUpdateInsights={onAnalyze}
            onStale={onStaleSuggestions}
          />
        </InsightSection>
      )}

      <InsightSection
        id="next-steps"
        title="Actionable next steps"
        icon={<ListChecks size={16} aria-hidden="true" />}
        count={tasksReady ? pendingCount : undefined}
      >
        {tasksLoading && !tasks && (
          <div className="space-y-3">
            <Skeleton className="h-14 rounded-lg" />
            <LoadingSpinner label="Loading tasks…" />
          </div>
        )}
        {tasksError && (
          <div className="vox-inline-error" role="alert">
            <span>{tasksError.message}</span>
            <Button variant="secondary" size="small" onClick={onRetryTasks}>
              Retry
            </Button>
          </div>
        )}
        {tasks && (
          <>
            <ActionChecklist
              tasks={tasks}
              segments={segments}
              busy={taskBusy}
              error={taskError}
              onToggle={onToggleTask}
              onEdit={onEditTask}
              onJump={onJump}
            />
            <Button
              variant="ghost"
              size="small"
              className="vox-open-tasks"
              onClick={onSwitchTasks}
            >
              Open all tasks
            </Button>
          </>
        )}
      </InsightSection>

      {!!data.decisions.length && (
        <InsightSection
          id="decisions"
          title="Decisions and alternatives"
          icon={<GitBranch size={16} aria-hidden="true" />}
          count={data.decisions.length}
        >
          <div className="vox-decision-list">
            {data.decisions.map((decision, index) => (
              <article className="vox-decision-item" key={`decision-${index}`}>
                <h3>{decision.text}</h3>
                {decision.reasoning && (
                  <div className="vox-decision-reason">
                    <span>Reason</span>
                    <p>{decision.reasoning}</p>
                  </div>
                )}
                <EvidenceChip
                  evidence={decision.evidence}
                  segments={segments}
                  onJump={onJump}
                />
                {!!decision.alternatives.length && (
                  <details className="vox-alternatives">
                    <summary>
                      Alternatives considered
                      <ChevronDown size={14} aria-hidden="true" />
                    </summary>
                    <div className="vox-alternative-list">
                      {decision.alternatives.map((alternative, alternativeIndex) => (
                        <div
                          className="vox-alternative-item"
                          key={`alternative-${index}-${alternativeIndex}`}
                        >
                          <p>{alternative.text}</p>
                          <EvidenceChip
                            evidence={alternative.evidence}
                            segments={segments}
                            onJump={onJump}
                          />
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </article>
            ))}
          </div>
        </InsightSection>
      )}

      {!!data.commitments?.length && (
        <InsightSection
          id="commitments"
          title="Commitments"
          count={data.commitments.length}
        >
          <div className="vox-finding-list">
            {data.commitments.map((commitment, index) => {
              const speaker = resolveCommitmentSpeaker(commitment, speakers);
              return (
                <article className="vox-finding-item" key={`commitment-${index}`}>
                  <span className="vox-finding-owner"><Owner name={speaker.name} /></span>
                  <p>{commitment.text}</p>
                  {commitment.due && (
                    <span className="vox-muted-copy">
                      Due {commitment.due}
                    </span>
                  )}
                  <EvidenceChip
                    evidence={commitment.evidence}
                    segments={segments}
                    onJump={onJump}
                  />
                  <Button
                    variant="ghost"
                    size="small"
                    onClick={() => createCommitmentTask(commitment)}
                  >
                    Create task
                  </Button>
                </article>
              );
            })}
          </div>
        </InsightSection>
      )}

      {!!data.risks.length && (
        <InsightSection
          id="risks"
          title="Risks and blockers"
          icon={<TriangleAlert size={16} aria-hidden="true" />}
          count={data.risks.length}
        >
          <div className="vox-finding-list">
            {data.risks.map((risk, index) => (
              <FindingRow
                key={`risk-${index}`}
                item={risk}
                segments={segments}
                onJump={onJump}
                onCreateTask={() => onCreateTask(taskFromFinding(risk))}
                icon={<TriangleAlert size={15} aria-hidden="true" />}
              />
            ))}
          </div>
        </InsightSection>
      )}

      {!!data.questions.length && (
        <InsightSection
          id="questions"
          title="Open questions"
          icon={<CircleHelp size={16} aria-hidden="true" />}
          count={data.questions.length}
        >
          <div className="vox-finding-list">
            {data.questions.map((question, index) => (
              <FindingRow
                key={`question-${index}`}
                item={question}
                segments={segments}
                onJump={onJump}
                onCreateTask={() => onCreateTask(taskFromFinding(question))}
                onCopy={() => void copyQuestion(question.text, index)}
                copied={copiedQuestion === index}
                copyError={copiedQuestion === -1}
                icon={<CircleHelp size={15} aria-hidden="true" />}
              />
            ))}
          </div>
        </InsightSection>
      )}

      {!!data.financial_insights?.length && (
        <InsightSection
          id="financial"
          title="Financial insights"
          icon={<DollarSign size={16} aria-hidden="true" />}
          count={data.financial_insights.length}
        >
          <div className="vox-financial-list">
            {data.financial_insights.map((item, index) => (
              <article className="vox-financial-item" key={`financial-${index}`}>
                <div className="vox-financial-copy">
                  <p>{item.description}</p>
                  <strong>{financialValue(item)}</strong>
                </div>
                <span className={`vox-status-pill vox-financial-${item.status.toLowerCase()}`}>
                  {item.status}
                </span>
                <EvidenceChip
                  evidence={item.evidence}
                  segments={segments}
                  onJump={onJump}
                />
              </article>
            ))}
          </div>
        </InsightSection>
      )}

      {!data.summary.length &&
        !data.decisions.length &&
        !data.commitments?.length &&
        !data.risks.length &&
        !data.questions.length &&
        !data.financial_insights?.length &&
        !pendingSuggestions.length && (
          <p className="vox-muted-copy">
            No additional insights were extracted from this meeting.
          </p>
        )}
    </div>
  );
}

type FindingRowProps = {
  item: EvidenceFinding;
  segments: Transcript["segments"];
  onJump: (reference: number) => void;
  onCreateTask: () => void;
  onCopy?: () => void;
  copied?: boolean;
  copyError?: boolean;
  icon: ReactNode;
};

function FindingRow({
  item,
  segments,
  onJump,
  onCreateTask,
  onCopy,
  copied,
  copyError,
  icon,
}: FindingRowProps) {
  return (
    <article className="vox-finding-item">
      <div className="vox-finding-text">
        {icon}
        <p>{item.text}</p>
      </div>
      <EvidenceChip
        evidence={item.evidence}
        segments={segments}
        onJump={onJump}
      />
      <div className="vox-finding-actions">
        <Button variant="ghost" size="small" onClick={onCreateTask}>
          Create task
        </Button>
        {onCopy && (
          <Button variant="ghost" size="small" onClick={onCopy}>
            <Copy size={13} aria-hidden="true" />
            {copied ? "Copied" : "Copy"}
          </Button>
        )}
        {copyError && (
          <span className="vox-form-error" role="status">
            Could not copy
          </span>
        )}
      </div>
    </article>
  );
}
