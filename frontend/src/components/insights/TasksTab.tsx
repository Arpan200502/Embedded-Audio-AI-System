import { ListChecks, Plus } from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import type { MeetingTask } from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import ActionChecklist from "./ActionChecklist";

type Props = {
  tasks: MeetingTask[] | undefined;
  loading: boolean;
  loadError: Error | null;
  taskBusy: boolean;
  taskError: string | null;
  segments: Transcript["segments"];
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (task: MeetingTask) => void;
  onToggle: (task: MeetingTask, completed: boolean) => void;
  onJump: (reference: number) => void;
};

export default function TasksTab({
  tasks,
  loading,
  loadError,
  taskBusy,
  taskError,
  segments,
  onRetry,
  onCreate,
  onEdit,
  onToggle,
  onJump,
}: Props) {
  if (loading && !tasks) {
    return (
      <div className="vox-tab-skeleton" aria-label="Loading tasks">
        <Skeleton className="h-6 w-2/5 rounded-md" />
        <Skeleton className="h-20 rounded-xl" />
        <LoadingSpinner label="Loading checklist…" />
      </div>
    );
  }

  return (
    <div className="vox-tasks-tab">
      <header className="vox-tab-heading">
        <div>
          <span className="vox-eyebrow">Meeting workspace</span>
          <h2><ListChecks size={19} aria-hidden="true" /> Tasks</h2>
        </div>
        <Button
          variant="primary"
          size="small"
          disabled={taskBusy}
          onClick={onCreate}
        >
          <Plus size={15} aria-hidden="true" />
          Add task
        </Button>
      </header>

      {loadError && (
        <div className="vox-inline-error" role="alert">
          <span>{loadError.message}</span>
          <Button variant="secondary" size="small" onClick={onRetry}>
            Retry
          </Button>
        </div>
      )}

      {tasks && (
        <ActionChecklist
          tasks={tasks}
          segments={segments}
          busy={taskBusy}
          error={taskError}
          onToggle={onToggle}
          onEdit={onEdit}
          onJump={onJump}
        />
      )}
    </div>
  );
}
