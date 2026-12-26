import { useState } from "react";
import { Button, TextInput } from "../ui/UI";
import { Dialog } from "../ui/Dialog";
import type { Meeting } from "../../types/meeting";

type Props = {
  meeting: Meeting | null;
  mode: "rename" | "delete" | null;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
};

function RenameForm({
  initialTitle,
  pending,
  error,
  onClose,
  onRename,
}: {
  initialTitle: string;
  pending: boolean;
  error: string | null;
  onClose: () => void;
  onRename: (title: string) => void;
}) {
  const [title, setTitle] = useState(initialTitle);

  return (
    <form
      className="vox-meeting-dialog-body"
      onSubmit={(event) => {
        event.preventDefault();
        onRename(title.trim());
      }}
    >
      <label htmlFor="vox-meeting-rename">Meeting title</label>
      <TextInput
        id="vox-meeting-rename"
        autoFocus
        required
        maxLength={150}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        disabled={pending}
      />
      <p className="vox-meeting-dialog-hint">Titles can be up to 150 characters.</p>
      {error && <p className="vox-meeting-dialog-error" role="alert">{error}</p>}
      <div className="vox-meeting-dialog-actions">
        <Button type="button" onClick={onClose} disabled={pending}>Cancel</Button>
        <Button
          type="submit"
          variant="primary"
          disabled={pending || !title.trim()}
        >
          {pending ? "Saving…" : "Save title"}
        </Button>
      </div>
    </form>
  );
}

export default function MeetingDialogs({
  meeting,
  mode,
  pending,
  error,
  onClose,
  onRename,
  onDelete,
}: Props) {
  const open = Boolean(meeting && mode);

  return (
    <Dialog
      open={open}
      title={mode === "rename" ? "Rename meeting" : "Delete meeting"}
      onClose={onClose}
    >
      {mode === "rename" && meeting ? (
        <RenameForm
          key={meeting.id}
          initialTitle={meeting.title}
          pending={pending}
          error={error}
          onClose={onClose}
          onRename={onRename}
        />
      ) : mode === "delete" ? (
        <div className="vox-meeting-dialog-body">
          <p>
            Delete <strong>{meeting?.title}</strong>? This action cannot be undone.
            Any audio shared with another meeting will be kept.
          </p>
          {error && <p className="vox-meeting-dialog-error" role="alert">{error}</p>}
          <div className="vox-meeting-dialog-actions">
            <Button onClick={onClose} disabled={pending}>Cancel</Button>
            <Button
              variant="danger"
              onClick={onDelete}
              disabled={pending}
            >
              {pending ? "Deleting…" : "Delete meeting"}
            </Button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
