import { voxMotion } from "../../config/motion";
import { useEffect, useState } from "react";
import { useBlocker } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { ApiError, changeTranscript, createMeetingTask } from "../../api/intelligence";
import type { TaskDraft } from "../../types/intelligence";
import { getErrorRetryAfterSeconds } from "../../utils/processing";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/UI";
import TaskEditorDialog from "../insights/TaskEditorDialog";
import { ComparisonText, DraftField } from "./CorrectionFields";
import type { Row, Segment } from "./model";

export type Draft = { id: string; base: string; text: string };
type Comparison = { id: string; restore: boolean };
function message(error: Error | null) {
  if (error instanceof ApiError && error.status === 429) {
    const delay = getErrorRetryAfterSeconds(error);
    return delay ? "Too many requests. Retry in " + delay + " seconds." : "Too many requests. Try again shortly.";
  }
  return error?.message ?? null;
}

export function useCorrections(id: string, rows: Row[], notify: (text: string) => void, reduce: boolean) {
  const cache = useQueryClient();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [next, setNext] = useState<{ target?: Segment } | null>(null);
  const [comparison, compare] = useState<Comparison | null>(null);
  const [task, setTask] = useState<{ id: string; text: string } | null>(null);
  const current = draft && rows.find(r => r.segment.id === draft.id)?.segment;
  const original = comparison && rows.find(r => r.segment.id === comparison.id)?.segment;
  const dirty = !!draft && draft.text.trim() !== draft.base.trim();
  const blocker = useBlocker(dirty);
  const blocked = blocker.state === "blocked";
  const validation = !draft ? null : !draft.text.trim() ? "Enter transcript text." :
    Array.from(draft.text.trim()).length > 10000 ? "Use at most 10,000 characters." :
    current?.text !== draft.base ? "The saved segment changed. Copy your draft before reopening this edit." : null;

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function finish() {
    const target = next?.target;
    setDraft(target ? { id: target.id, base: target.text, text: target.text } : null);
    setNext(null);
    if (blocker.state === "blocked") blocker.proceed();
  }

  function refresh(keys: string[][]) {
    return Promise.all(keys.map(queryKey => cache.invalidateQueries({ queryKey })));
  }
  const change = useMutation({
    mutationFn: ({ segment, text }: { segment: string; text: string | null }) =>
      changeTranscript(id, segment, text),
    onMutate: () => cache.cancelQueries({ queryKey: ["transcript", id] }),
    onSuccess: (result, variables) => {
      cache.setQueryData(["transcript", id], result);
      if (variables.text === null) compare(null);
      else finish();
      notify(variables.text === null ? "Original text restored" : "Saved");
      void refresh([["transcript", id], ["meeting", id], ["meetings"], ["insights", id], ["speakers", id]]);
    },
  });
  const create = useMutation({
    mutationFn: (value: TaskDraft) => createMeetingTask(id, {
      ...value, segment_id: task!.id, origin: "transcript",
    }),
    onSuccess: () => {
      setTask(null);
      notify("Task created");
      void refresh([["tasks", id], ["meeting", id], ["meetings"], ["task-stats"], ["speakers", id]]);
    },
  });
  const busy = change.isPending;
  const canSave = dirty && !validation && !busy;
  function save() {
    if (draft && canSave) change.mutate({ segment: draft.id, text: draft.text.trim() });
  }
  function edit(target?: Segment) {
    if (busy) return;
    change.reset();
    if (dirty) setNext({ target });
    else setDraft(target ? { id: target.id, base: target.text, text: target.text } : null);
  }
  function stay() {
    setNext(null);
    if (blocker.state === "blocked") blocker.reset();
  }
  const error = validation || message(change.error);
  const saveButton = <Button variant="primary" disabled={!canSave} onClick={save}>
    {busy ? "Saving…" : "Save changes"}
  </Button>;
  const editor = draft && <motion.div className="tx-editor" initial={reduce ? false : { opacity: 0, y: -3 }}
    animate={{ opacity: 1, y: 0 }} transition={reduce ? { duration: 0 } : voxMotion.panel}>
    <DraftField key={draft.id} draft={draft} disabled={busy} save={save}
      cancel={() => edit()} update={text => { change.reset(); setDraft({ ...draft, text }); }} />
    {error && <p role="alert">{error}</p>}
    <div className="vox-dialog-actions">
      <Button variant="secondary" disabled={busy} onClick={() => edit()}>Cancel</Button>
      {saveButton}
    </div>
  </motion.div>;

  return {
    draft, editor, edit, busy,
    compare: (segment: Segment, restore: boolean) => {
      change.reset();
      compare({ id: segment.id, restore });
    },
    task: (segment: Segment, text: string) => {
      create.reset();
      setTask({ id: segment.id, text: text || segment.text });
    },
    dialogs: <>
      <Dialog open={!!next || blocked} title="Save transcript changes?" role="alertdialog" onClose={stay}>
        <p>Your draft has unsaved changes.</p>
        {error && <p role="alert">{error}</p>}
        <div className="vox-dialog-actions">
          <Button variant="secondary" disabled={busy} onClick={stay}>Continue editing</Button>
          <Button variant="danger" disabled={busy} onClick={finish}>Discard changes</Button>
          {saveButton}
        </div>
      </Dialog>
      {comparison && <Dialog open className="tx-comparison" title={comparison.restore ? "Restore original text?" : "Transcript comparison"}
        onClose={() => { if (!busy) compare(null); }}>
        {original?.original_text != null ? <>
          <ComparisonText before={original.original_text} after={original.text} />
          {change.error && <p role="alert">{message(change.error)}</p>}
          {comparison.restore && <div className="vox-dialog-actions">
            <Button variant="secondary" disabled={busy} onClick={() => compare(null)}>Cancel</Button>
            <Button variant="primary" disabled={busy} onClick={() =>
              change.mutate({ segment: original.id, text: null })}>
              {busy ? "Restoring…" : "Restore original text"}
            </Button>
          </div>}
        </> : <p>Original text unavailable.</p>}
      </Dialog>}
      <TaskEditorDialog open={!!task} task={null} saving={create.isPending}
        error={message(create.error)} onClose={() => { if (!create.isPending) setTask(null); }}
        initial={task && { text: task.text, assignee: "Unassigned", assignee_label: null,
          priority: "Medium", due: null, due_date: null, evidence: [] }}
        onSave={async value => { if (!create.isPending) create.mutate(value); }} />
    </>,
  };
}
