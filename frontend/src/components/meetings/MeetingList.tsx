import { CalendarDays, Search } from "lucide-react";
import type { Meeting } from "../../types/meeting";
import { LoadingSpinner, Surface } from "../ui/UI";
import MeetingRow from "./MeetingRow";

type Props = {
  meetings: Meeting[];
  loading: boolean;
  error: string | null;
  search: string;
  groupByDate: boolean;
  pinnedIds: string[];
  finishingId: string | null;
  finishError: { id: string; message: string } | null;
  emptyTitle: string;
  emptyDescription: string;
  onRetry: () => void;
  onTogglePin: (meeting: Meeting) => void;
  onRename: (meeting: Meeting) => void;
  onDelete: (meeting: Meeting) => void;
  onResume: (meeting: Meeting) => void;
  onFinish: (meeting: Meeting) => void;
};

function localDayKey(value: string | Date) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "unknown-date";
  }
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function localDayLabel(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "Date unavailable";
  }
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (localDayKey(value) === localDayKey(today)) {
    return "Today";
  }
  const yesterdayKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
  if (localDayKey(value) === yesterdayKey) {
    return "Yesterday";
  }
  return new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
  }).format(date);
}

export default function MeetingList({
  meetings,
  loading,
  error,
  search,
  groupByDate,
  pinnedIds,
  finishingId,
  finishError,
  emptyTitle,
  emptyDescription,
  onRetry,
  onTogglePin,
  onRename,
  onDelete,
  onResume,
  onFinish,
}: Props) {
  if (loading && meetings.length === 0) {
    return (
      <Surface className="vox-meeting-list">
        {[1, 2, 3, 4].map((item) => (
          <div className="vox-meeting-skeleton" key={item} aria-hidden="true" />
        ))}
        <LoadingSpinner label="Loading meetings…" />
      </Surface>
    );
  }

  if (error) {
    return (
      <Surface className="vox-meeting-list vox-meeting-list-error">
        <p role="alert">{error}</p>
        <button type="button" className="vox-button vox-button-secondary vox-button-small" onClick={onRetry}>
          Try again
        </button>
      </Surface>
    );
  }

  if (!meetings.length) {
    const hasSearch = Boolean(search.trim());
    const EmptyIcon = hasSearch ? Search : CalendarDays;
    return (
      <Surface className="vox-meeting-list vox-meeting-empty">
        <EmptyIcon size={22} aria-hidden="true" />
        <h2>{emptyTitle}</h2>
        <p>{emptyDescription}</p>
      </Surface>
    );
  }

  const groups = new Map<string, Meeting[]>();
  for (const meeting of meetings) {
    const key = localDayKey(meeting.created_at);
    const group = groups.get(key) ?? [];
    group.push(meeting);
    groups.set(key, group);
  }

  function renderMeeting(meeting: Meeting) {
    return (
      <MeetingRow
        key={meeting.id}
        meeting={meeting}
        search={search}
        pinned={pinnedIds.includes(meeting.id)}
        finishing={finishingId === meeting.id}
        finishError={finishError?.id === meeting.id ? finishError.message : null}
        onTogglePin={() => onTogglePin(meeting)}
        onRename={() => onRename(meeting)}
        onDelete={() => onDelete(meeting)}
        onResume={() => onResume(meeting)}
        onFinish={() => onFinish(meeting)}
      />
    );
  }

  return (
    <Surface className="vox-meeting-list">
      {groupByDate
        ? Array.from(groups.entries()).map(([key, items]) => (
          <section className="vox-meeting-day-group" key={key} aria-label={localDayLabel(items[0].created_at)}>
            <h2 className="vox-meeting-day-heading">{localDayLabel(items[0].created_at)}</h2>
            {items.map(renderMeeting)}
          </section>
        ))
        : meetings.map(renderMeeting)}
      {loading && <LoadingSpinner label="Updating meetings…" />}
    </Surface>
  );
}
