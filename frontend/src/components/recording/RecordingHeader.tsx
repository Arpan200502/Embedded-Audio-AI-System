import { useState } from "react";
import type { FormEvent } from "react";
import { Check, Pencil, X } from "lucide-react";
import type { FinalizeStage, RecordingStatus } from "./types";
import { formatRecordingTime } from "../../utils/recording";

type Props = {
  title: string;
  status: RecordingStatus;
  finalizeStage: FinalizeStage | null;
  duration: number;
  canRename: boolean;
  onRename?: (title: string) => Promise<boolean>;
};

type HeaderState = {
  label: string;
  tone: "recording" | "paused" | "connecting" | "finalizing" | "interrupted";
  connection: string | null;
  connectionTone: "connected" | "connecting" | "interrupted" | null;
};

function headerState(
  status: RecordingStatus,
  finalizeStage: FinalizeStage | null,
): HeaderState {
  switch (status) {
    case "requesting_permission":
      return {
        label: "Preparing",
        tone: "connecting",
        connection: null,
        connectionTone: null,
      };
    case "connecting":
      return {
        label: "Connecting",
        tone: "connecting",
        connection: "Connecting",
        connectionTone: "connecting",
      };
    case "recording":
      return {
        label: "Recording",
        tone: "recording",
        connection: "Connected",
        connectionTone: "connected",
      };
    case "paused":
      return {
        label: "Paused",
        tone: "paused",
        connection: "Connected",
        connectionTone: "connected",
      };
    case "stopping":
      return {
        label: "Finishing",
        tone: "finalizing",
        connection: "Connected",
        connectionTone: "connected",
      };
    case "finalizing":
      return {
        label:
          finalizeStage === "saving"
            ? "Saving"
            : finalizeStage === "preparing"
              ? "Preparing"
              : "Finishing",
        tone: "finalizing",
        connection: null,
        connectionTone: null,
      };
    case "interrupted":
      return {
        label: "Interrupted",
        tone: "interrupted",
        connection: "Connection interrupted",
        connectionTone: "interrupted",
      };
    default:
      return {
        label: "Ready",
        tone: "connecting",
        connection: null,
        connectionTone: null,
      };
  }
}

export default function RecordingHeader({
  title,
  status,
  finalizeStage,
  duration,
  canRename,
  onRename,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [saving, setSaving] = useState(false);
  const state = headerState(status, finalizeStage);
  const formatted = formatRecordingTime(duration);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!onRename || saving) {
      return;
    }
    const nextTitle = draft.trim().slice(0, 150);
    if (!nextTitle || nextTitle === title) {
      setDraft(title);
      setEditing(false);
      return;
    }

    setSaving(true);
    const ok = await onRename(nextTitle);
    setSaving(false);
    if (ok) {
      setEditing(false);
    }
  }

  function cancel() {
    setDraft(title);
    setEditing(false);
  }

  return (
    <header className="vox-rec-header">
      <div className="vox-rec-title-group">
        {editing ? (
          <form className="vox-rec-title-form" onSubmit={submit}>
            <input
              className="vox-rec-title-input"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              maxLength={150}
              autoFocus
              disabled={saving}
              aria-label="Meeting title"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  cancel();
                }
              }}
            />
            <button
              type="submit"
              className="vox-rec-title-action"
              disabled={saving}
              aria-label="Save title"
              title="Save title"
            >
              <Check size={15} strokeWidth={2} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="vox-rec-title-action"
              onClick={cancel}
              disabled={saving}
              aria-label="Cancel title edit"
              title="Cancel"
            >
              <X size={15} strokeWidth={2} aria-hidden="true" />
            </button>
          </form>
        ) : (
          <>
            <h1 className="vox-rec-title" title={title}>
              {title}
            </h1>
            {canRename && onRename && status !== "interrupted" && (
              <button
                type="button"
                className="vox-rec-title-edit"
                onClick={() => {
                  setDraft(title);
                  setEditing(true);
                }}
                aria-label="Rename meeting"
                title="Rename meeting"
              >
                <Pencil size={14} strokeWidth={1.8} aria-hidden="true" />
              </button>
            )}
          </>
        )}
      </div>

      <div className="vox-rec-status-group">
        <span
          className="vox-rec-status-item vox-rec-status-primary"
          role="status"
          aria-live="polite"
        >
          <span
            className={`vox-rec-status-dot vox-rec-status-dot-${state.tone}`}
            aria-hidden="true"
          />
          <span className={`vox-rec-status-label vox-rec-status-label-${state.tone}`}>
            {state.label}
          </span>
        </span>
        <span className="vox-rec-header-sep" aria-hidden="true" />
        <span className="vox-rec-duration" aria-label={`Elapsed time ${formatted}`}>
          {formatted}
        </span>
        {state.connection && state.connectionTone && (
          <>
            <span className="vox-rec-header-sep vox-rec-header-sep-connection" aria-hidden="true" />
            <span className="vox-rec-connection">
              <span
                className={`vox-rec-connection-dot vox-rec-connection-dot-${state.connectionTone}`}
                aria-hidden="true"
              />
              {state.connection}
            </span>
          </>
        )}
      </div>
    </header>
  );
}
