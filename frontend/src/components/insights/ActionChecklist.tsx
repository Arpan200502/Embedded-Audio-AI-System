import { voxMotion } from "../../config/motion";
import { Owner } from "../speakers/SpeakerAvatar";
import { motion, useReducedMotion } from "motion/react";
import { Check, PencilLine } from "lucide-react";
import { useAppearance } from "../../hooks/appearance";
import { Button, EmptyState } from "../ui/UI";
import EvidenceChip from "./EvidenceChip";
import type { Transcript } from "../../api/transcripts";
import type { MeetingTask } from "../../types/intelligence";

type Props = {
  tasks: MeetingTask[];
  segments: Transcript["segments"];
  busy: boolean;
  error: string | null;
  onToggle: (task: MeetingTask, completed: boolean) => void;
  onEdit: (task: MeetingTask) => void;
  onJump: (reference: number) => void;
};

export default function ActionChecklist({
  tasks,
  segments,
  busy,
  error,
  onToggle,
  onEdit,
  onJump,
}: Props) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const completed = tasks.filter((task) => task.completed).length;
  const progress = tasks.length
    ? Math.round((completed / tasks.length) * 100)
    : 0;

  if (!tasks.length) {
    return (
      <EmptyState
        icon={<Check size={20} />}
        title="No checklist tasks yet"
        description="Generated and confirmed tasks will appear here."
      />
    );
  }

  return (
    <div className="vox-checklist">
      <div className="vox-checklist-progress">
        <div className="flex items-center justify-between gap-3">
          <span>{completed} of {tasks.length} completed</span>
          <span>{progress}%</span>
        </div>
        <div
          className="vox-progress-track"
          role="progressbar"
          aria-label="Checklist completion"
          aria-valuemin={0}
          aria-valuemax={tasks.length}
          aria-valuenow={completed}
        >
          <motion.span
            className="vox-progress-fill"
            initial={false}
            animate={{ width: `${progress}%` }}
            transition={reduceMotion ? { duration: 0 } : voxMotion.page}
          />
        </div>
      </div>

      {error && <p className="vox-form-error" role="alert">{error}</p>}

      <div className="vox-checklist-items">
        {tasks.map((task) => (
          <motion.article
            key={task.id}
            id={`task-${task.id}`}
            data-task-id={task.id}
            className="vox-checklist-item"
            layout={!reduceMotion}
            animate={{ opacity: 1 }}
            transition={reduceMotion ? { duration: 0 } : voxMotion.panel}
          >
            <input
              type="checkbox"
              className="vox-checkbox"
              checked={task.completed}
              disabled={busy}
              aria-label={`${task.completed ? "Mark incomplete" : "Complete"}: ${task.text}`}
              onChange={(event) => onToggle(task, event.target.checked)}
            />
            <div className="vox-checklist-copy">
              <p className={task.completed ? "is-completed" : ""}>
                {task.text}
              </p>
              <div className="vox-task-meta">
                <Owner name={task.assignee || "Unassigned"} />
                <span className={`vox-priority vox-priority-${task.priority.toLowerCase()}`}>
                  {task.priority}
                </span>
                {(task.due_date || task.due) && (
                  <span>{task.due_date || task.due}</span>
                )}
              </div>
              <EvidenceChip
                evidence={task.evidence}
                segments={segments}
                onJump={onJump}
              />
            </div>
            <Button
              variant="ghost"
              size="small"
              className="vox-task-edit"
              aria-label={`Edit task: ${task.text}`}
              disabled={busy}
              onClick={() => onEdit(task)}
            >
              <PencilLine size={14} aria-hidden="true" />
              Edit
            </Button>
          </motion.article>
        ))}
      </div>
    </div>
  );
}
