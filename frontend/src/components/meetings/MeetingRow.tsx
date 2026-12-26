import { FileAudio, Mic, Pin, Sparkles, Users } from "lucide-react";
import { Link } from "react-router-dom";
import type { Meeting } from "../../types/meeting";
import { formatDate, formatDuration } from "../../utils/format";
import MeetingActionMenu from "./MeetingActionMenu";
import MeetingStatus from "./MeetingStatus.tsx";

type Props = {
  meeting: Meeting;
  search: string;
  pinned: boolean;
  finishing: boolean;
  finishError: string | null;
  onTogglePin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onResume: () => void;
  onFinish: () => void;
};

function highlight(text: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) {
    return text;
  }
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const parts = text.split(new RegExp(`(${escaped})`, "ig"));
  return parts.map((part, index) =>
    part.toLocaleLowerCase() === trimmed.toLocaleLowerCase()
      ? <mark key={`${index}-${part}`}>{part}</mark>
      : part,
  );
}

export default function MeetingRow({
  meeting,
  search,
  pinned,
  finishing,
  finishError,
  onTogglePin,
  onRename,
  onDelete,
  onResume,
  onFinish,
}: Props) {
  const isUpload = meeting.source === "upload";
  const SourceIcon = isUpload ? FileAudio : Mic;
  const taskCount = meeting.task_count ?? 0;
  const completedTasks = meeting.completed_task_count ?? 0;

  return (
    <article className="vox-meeting-row-wrap">
      <Link
        to={`/meetings/${meeting.id}`}
        className="vox-meeting-row"
        aria-label={`Open ${meeting.title}`}
      >
        <span className="vox-meeting-icon" aria-hidden="true">
          <SourceIcon size={18} strokeWidth={1.75} />
        </span>
        <span className="vox-meeting-copy">
          <strong>{highlight(meeting.title, search)}</strong>
          <span className="vox-meeting-row-meta">
            <span>{formatDate(meeting.created_at)}</span>
            <span className="vox-meeting-source">{isUpload ? "Upload" : "Recording"}</span>
            {meeting.audio_available && (
              <span className="vox-meeting-audio-indicator">Audio available</span>
            )}
          </span>
        </span>
        <span className="vox-meeting-row-details">
          {meeting.has_insights && (
            <span className="vox-meeting-insights">
              <Sparkles size={13} aria-hidden="true" />
              Insights ready
            </span>
          )}
          {(meeting.speaker_count ?? 0) > 0 && (
            <span className="vox-meeting-count">
              <Users size={13} aria-hidden="true" />
              {meeting.speaker_count}
            </span>
          )}
          {taskCount > 0 && (
            <span className="vox-meeting-count" aria-label={`${completedTasks} of ${taskCount} tasks complete`}>
              {completedTasks}/{taskCount} tasks
            </span>
          )}
        </span>
        <MeetingStatus status={meeting.status} />
        <span className="vox-meeting-duration">
          {formatDuration(meeting.duration_seconds)}
        </span>
        {pinned && (
          <Pin
            size={14}
            className="vox-meeting-pin-indicator"
            aria-label="Pinned"
          />
        )}
      </Link>
      <MeetingActionMenu
        meeting={meeting}
        pinned={pinned}
        finishing={finishing}
        onTogglePin={onTogglePin}
        onRename={onRename}
        onDelete={onDelete}
        onResume={onResume}
        onFinish={onFinish}
      />
      {finishError && (
        <div className="vox-meeting-row-error" role="alert">
          <span>{finishError}</span>
          <button type="button" onClick={onFinish}>Retry finish</button>
        </div>
      )}
    </article>
  );
}
