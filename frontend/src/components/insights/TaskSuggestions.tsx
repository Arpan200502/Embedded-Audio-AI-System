import { voxMotion } from "../../config/motion";
import { Owner } from "../speakers/SpeakerAvatar";
import {
  AnimatePresence,
  motion,
  useReducedMotion,
} from "motion/react";
import { Check, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  acceptTaskSuggestion,
  dismissTaskSuggestion,
  isStaleTaskSuggestionError,
} from "../../api/intelligence";
import type { Transcript } from "../../api/transcripts";
import { useAppearance } from "../../hooks/appearance";
import type {
  MeetingTask,
  TaskSuggestion as TaskSuggestionData,
} from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import EvidenceChip from "./EvidenceChip";

type CardProps = {
  meetingId: string;
  suggestion: TaskSuggestionData;
  segments: Transcript["segments"];
  onJump: (reference: number) => void;
  onUpdateInsights: () => void;
  onStale: () => void;
};

function TaskSuggestionCard({
  meetingId,
  suggestion,
  segments,
  onJump,
  onUpdateInsights,
  onStale,
}: CardProps) {
  const cache = useQueryClient();
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const suggestionKey = ["task-suggestions", meetingId];

  const accept = useMutation({
    mutationFn: () => acceptTaskSuggestion(meetingId, suggestion.id),
    onError: (error) => {
      if (isStaleTaskSuggestionError(error)) {
        onStale();
      }
    },
    onSuccess: async (task) => {
      cache.setQueryData<MeetingTask[]>(["tasks", meetingId], (current) => {
        if (!current) {
          return [task];
        }
        return current.some((item) => item.id === task.id)
          ? current
          : [...current, task];
      });
      cache.setQueryData<TaskSuggestionData[]>(suggestionKey, (current) =>
        current?.filter((item) => item.id !== suggestion.id),
      );
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["tasks", meetingId] }),
        cache.invalidateQueries({ queryKey: suggestionKey }),
        cache.invalidateQueries({ queryKey: ["meeting", meetingId] }),
        cache.invalidateQueries({ queryKey: ["meetings"] }),
        cache.invalidateQueries({ queryKey: ["task-stats"] }),
      ]);
    },
  });

  const dismiss = useMutation({
    mutationFn: () => dismissTaskSuggestion(meetingId, suggestion.id),
    onError: (error) => {
      if (isStaleTaskSuggestionError(error)) {
        onStale();
      }
    },
    onSuccess: async () => {
      cache.setQueryData<TaskSuggestionData[]>(suggestionKey, (current) =>
        current?.filter((item) => item.id !== suggestion.id),
      );
      await Promise.all([
        cache.invalidateQueries({ queryKey: suggestionKey }),
        cache.invalidateQueries({ queryKey: ["meeting", meetingId] }),
        cache.invalidateQueries({ queryKey: ["meetings"] }),
      ]);
    },
  });

  const pending = accept.isPending || dismiss.isPending;
  const error = accept.error ?? dismiss.error;
  const stale = isStaleTaskSuggestionError(error);

  return (
    <motion.article
      className="vox-suggestion-item"
      initial={reduceMotion ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0, marginBlock: 0 }}
      layout={!reduceMotion}
      transition={reduceMotion ? { duration: 0 } : voxMotion.panel}
    >
      <div className="vox-suggestion-copy">
        <p className="font-medium">{suggestion.text}</p>
        <div className="vox-task-meta">
          <Owner name={suggestion.assignee || "Unassigned"} />
          <span className={`vox-priority vox-priority-${suggestion.priority.toLowerCase()}`}>
            {suggestion.priority}
          </span>
          {(suggestion.due_date || suggestion.due) && (
            <span>{suggestion.due_date || suggestion.due}</span>
          )}
        </div>
        <EvidenceChip
          evidence={suggestion.evidence}
          segments={segments}
          onJump={onJump}
        />
      </div>
      <div className="vox-suggestion-actions">
        <Button
          variant="ghost"
          size="small"
          disabled={pending}
          onClick={() => dismiss.mutate()}
        >
          <X size={14} aria-hidden="true" />
          Dismiss
        </Button>
        <Button
          variant="primary"
          size="small"
          disabled={pending}
          onClick={() => accept.mutate()}
        >
          <Check size={14} aria-hidden="true" />
          {accept.isPending ? "Accepting…" : "Accept"}
        </Button>
      </div>
      {error && (
        <div className="vox-suggestion-error" role="alert">
          <span>
            {stale
              ? "This suggestion is outdated because the analysis is stale. Regenerate insights to review current suggestions."
              : error.message}
          </span>
          {stale && (
            <Button
              variant="secondary"
              size="small"
              disabled={pending}
              onClick={onUpdateInsights}
            >
              Regenerate insights
            </Button>
          )}
        </div>
      )}
    </motion.article>
  );
}

type Props = {
  meetingId: string;
  suggestions: TaskSuggestionData[] | undefined;
  loading: boolean;
  error: Error | null;
  segments: Transcript["segments"];
  onJump: (reference: number) => void;
  onRetry: () => void;
  onUpdateInsights: () => void;
  onStale: () => void;
};

export default function TaskSuggestions({
  meetingId,
  suggestions,
  loading,
  error,
  segments,
  onJump,
  onRetry,
  onUpdateInsights,
  onStale,
}: Props) {
  if (loading) {
    return (
      <div className="space-y-3" aria-label="Loading task suggestions">
        <Skeleton className="h-16 rounded-xl" />
        <LoadingSpinner label="Loading suggestions…" />
      </div>
    );
  }

  if (error) {
    const stale = isStaleTaskSuggestionError(error);
    return (
      <div className="vox-inline-error" role="alert">
        <span>
          {stale
            ? "Suggestions are outdated because the analysis is stale. Regenerate insights to refresh them."
            : error.message}
        </span>
        {stale ? (
          <Button variant="secondary" size="small" onClick={onUpdateInsights}>
            Regenerate insights
          </Button>
        ) : (
          <Button variant="secondary" size="small" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  }

  if (!suggestions?.length) {
    return <p className="vox-muted-copy">No new task suggestions.</p>;
  }

  return (
    <div className="vox-suggestion-list">
      <AnimatePresence initial={false}>
        {suggestions.map((suggestion) => (
          <TaskSuggestionCard
            key={suggestion.id}
            meetingId={meetingId}
            suggestion={suggestion}
            segments={segments}
            onJump={onJump}
            onUpdateInsights={onUpdateInsights}
            onStale={onStale}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}
