import { AlertTriangle, LoaderCircle, Play, RefreshCw } from "lucide-react";
import type { Meeting } from "../../types/meeting";

type Props = {
  meeting: Meeting | null;
  loading: boolean;
  error: string | null;
  finishError: string | null;
  finishing: boolean;
  onRetry: () => void;
  onResume: (meeting: Meeting) => void;
  onFinish: (meeting: Meeting) => void;
};

export default function MeetingRecoveryBanner({
  meeting,
  loading,
  error,
  finishError,
  finishing,
  onRetry,
  onResume,
  onFinish,
}: Props) {
  if (!meeting && !loading && !error) {
    return null;
  }

  return (
    <section className="vox-recovery-banner" aria-label="Recording recovery">
      <span className="vox-recovery-icon" aria-hidden="true">
        <AlertTriangle size={18} />
      </span>
      <div className="vox-recovery-copy">
        <strong>
          {error
            ? "Could not check interrupted recordings"
            : loading && !meeting
              ? "Checking recording recovery…"
              : "An interrupted recording was found"}
        </strong>
        <span>
          {error
            ? error
            : meeting
              ? `${meeting.title} · ${meeting.duration_seconds === null ? "Saved audio is available" : `${meeting.duration_seconds} seconds saved`}`
              : "Your saved recording is being checked."}
        </span>
        {finishError && <span className="vox-recovery-error" role="alert">{finishError}</span>}
      </div>
      {error ? (
        <button type="button" className="vox-recovery-action" onClick={onRetry}>
          <RefreshCw size={15} aria-hidden="true" />
          Retry
        </button>
      ) : meeting ? (
        <div className="vox-recovery-actions">
          {meeting.can_resume && (
            <button
              type="button"
              className="vox-recovery-action"
              onClick={() => onResume(meeting)}
            >
              <Play size={15} aria-hidden="true" />
              Resume
            </button>
          )}
          <button
            type="button"
            className="vox-recovery-action"
            disabled={finishing}
            onClick={() => onFinish(meeting)}
          >
            {finishing
              ? <LoaderCircle size={15} className="vox-spin" aria-hidden="true" />
              : <RefreshCw size={15} aria-hidden="true" />}
            {finishing ? "Finishing…" : "Finish"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
