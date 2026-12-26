import { useSpeakers } from "../speakers/directory";
import { useState } from "react";
import { Button, TextArea, TextInput } from "../ui/UI";
import { Dialog } from "../ui/Dialog";
import type { MeetingTask, TaskDraft } from "../../types/intelligence";

const emptyTask: TaskDraft = {
  text: "",
  assignee: "Unassigned",
  assignee_label: null,
  due: null,
  due_date: null,
  priority: "Medium",
  evidence: [],
};

function initialDraft(
  task: MeetingTask | null,
  initial: TaskDraft | null,
): TaskDraft {
  if (task) {
    return {
      text: task.text,
      assignee: task.assignee,
      assignee_label: task.assignee_label,
      due: task.due,
      due_date: task.due_date,
      priority: task.priority,
      evidence: task.evidence,
    };
  }
  return { ...emptyTask, ...initial, evidence: initial?.evidence ?? [] };
}

type Props = {
  open: boolean;
  task: MeetingTask | null;
  initial: TaskDraft | null;
  saving: boolean;
  error: string | null;
  onClose: () => void;
  onSave: (task: TaskDraft) => Promise<void>;
};

function TaskEditorForm({
  task,
  initial,
  saving,
  error,
  onClose,
  onSave,
}: Omit<Props, "open">) {
  const { people, identities } = useSpeakers();
  const [draft, setDraft] = useState<TaskDraft>(() =>
    initialDraft(task, initial),
  );

  return (
    <form
      className="vox-task-editor"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave({
          ...draft,
          text: draft.text.trim(),
          assignee: draft.assignee.trim() || "Unassigned",
          due: draft.due?.trim() || null,
          due_date: draft.due_date || null,
        });
      }}
    >
      <label className="vox-form-field">
        <span>Task</span>
        <TextArea
          required
          rows={3}
          autoFocus
          value={draft.text}
          onChange={(event) =>
            setDraft((value) => ({ ...value, text: event.target.value }))
          }
        />
      </label>

      {people.some(p => p.label) && <label className="vox-form-field">
        <span>Link to meeting speaker</span>
        <select className="vox-input" value={draft.assignee_label ?? ""}
          onChange={event => {
            const person = identities.get(event.target.value);
            setDraft(value => ({ ...value, assignee_label: person?.label || null,
              assignee: person?.label ? person.name : "Unassigned" }));
          }}>
          <option value="">No speaker link</option>
          {draft.assignee_label && !identities.has(draft.assignee_label) &&
            <option value={draft.assignee_label}>{draft.assignee}</option>}
          {people.filter(p => p.label).map(p =>
            <option key={p.label} value={p.label}>{p.name} · {p.label}</option>)}
        </select>
      </label>}
      <label className="vox-form-field">
        <span>Assignee</span>
        <TextInput
          value={draft.assignee}
          onChange={(event) =>
            setDraft((value) => ({
              ...value,
              assignee: event.target.value,
              assignee_label: null,
            }))
          }
        />
      </label>

      <div className="vox-task-editor-grid">
        <label className="vox-form-field">
          <span>Deadline</span>
          <TextInput
            placeholder="e.g. next Thursday"
            value={draft.due ?? ""}
            onChange={(event) =>
              setDraft((value) => ({
                ...value,
                due: event.target.value || null,
              }))
            }
          />
        </label>
        <label className="vox-form-field">
          <span>Structured date</span>
          <TextInput
            type="date"
            value={draft.due_date ?? ""}
            onChange={(event) =>
              setDraft((value) => ({
                ...value,
                due_date: event.target.value || null,
              }))
            }
          />
        </label>
      </div>

      <label className="vox-form-field">
        <span>Priority</span>
        <select
          className="vox-input"
          value={draft.priority}
          onChange={(event) => {
            const priority = event.target.value;
            if (
              priority === "High" ||
              priority === "Medium" ||
              priority === "Low"
            ) {
              setDraft((value) => ({ ...value, priority }));
            }
          }}
        >
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
      </label>

      {error && <p className="vox-form-error" role="alert">{error}</p>}

      <div className="vox-dialog-actions">
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {saving ? "Saving…" : task ? "Save changes" : "Create task"}
        </Button>
      </div>
    </form>
  );
}

export default function TaskEditorDialog({
  open,
  task,
  initial,
  saving,
  error,
  onClose,
  onSave,
}: Props) {
  return (
    <Dialog
      open={open}
      title={task ? "Edit task" : "Create task"}
      onClose={onClose}
    >
      {open && (
        <TaskEditorForm
          task={task}
          initial={initial}
          saving={saving}
          error={error}
          onClose={onClose}
          onSave={onSave}
        />
      )}
    </Dialog>
  );
}
