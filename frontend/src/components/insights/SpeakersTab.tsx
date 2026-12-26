import { useState } from "react";
import { Users, Pencil, Merge, ChevronLeft, ChevronRight, UserRoundCheck, X } from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import type { MeetingSpeaker } from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import { SpeakerAvatar } from "../speakers/SpeakerAvatar";
import { useSpeakers } from "../speakers/directory";
import type { Identity } from "../speakers/directory";
import { formatDuration } from "../../utils/format";
import EvidenceChip from "./EvidenceChip";

function SpeakerCard({ person, stats, segments, onJump }: {
  person: Identity; stats?: MeetingSpeaker;
  segments: Transcript["segments"]; onJump: (reference: number) => void;
}) {
  const { people, manage } = useSpeakers();
  const { label, name, references, labels } = person;
  const [index, setIndex] = useState(0);
  const current = Math.min(index, references.length - 1);
  const segment = segments[references[current] - 1];
  const suggestion = !person.confirmed && !stats?.suggestion_dismissed ? stats?.suggestion : null;
  function jump(position: number) {
    setIndex(position);
    onJump(references[position]);
  }
  return <article className="vox-speaker-item vox-person-card">
    <div className="vox-person-line">
      <SpeakerAvatar name={name} size="large" />
      <div className="vox-person-name">
        <h3>{name}</h3>
        <small>{label ? (labels.length > 1 ? "Merged labels " : "Label ") + labels.join(", ") : "No provider label"}{person.confirmed && " · Confirmed"}</small>
      </div>
      {!!label && <Button variant="ghost" size="small" onClick={() => manage({ kind: "rename", label })}>
        <Pencil size={14} aria-hidden />{person.confirmed ? "Rename" : "Name"}
      </Button>}
    </div>
    <div className="vox-speaker-stats">
      <span>{references.length} {references.length === 1 ? "segment" : "segments"}</span>
      {stats ? <>
        <span>{formatDuration(stats.duration_ms / 1000)} speaking</span>
        <span>{stats.percentage}% of talk time</span>
        <span>{stats.task_count} linked {stats.task_count === 1 ? "task" : "tasks"}</span>
      </> : <span>Speaking statistics unavailable</span>}
    </div>
    {stats && <div className="vox-person-track" aria-hidden>
      <div style={{ width: Math.max(0, Math.min(100, stats.percentage)) + "%" }} />
    </div>}
    <div className="vox-person-nav">
      <Button variant="ghost" size="small" aria-label={"Previous segment for " + name}
        disabled={current === 0} onClick={() => jump(current - 1)}><ChevronLeft size={15} /></Button>
      <Button size="small" onClick={() => jump(current)} title="Go to transcript segment">
        {current + 1} of {references.length} · {segment?.has_timing === false || !Number.isFinite(segment?.start)
          ? "Untimed" : formatDuration(segment.start / 1000)}
      </Button>
      <Button variant="ghost" size="small" aria-label={"Next segment for " + name}
        disabled={current === references.length - 1} onClick={() => jump(current + 1)}><ChevronRight size={15} /></Button>
      {!!label && labels.length === 1 && people.some(p => p.label && p.label !== label) &&
        <Button variant="ghost" size="small" onClick={() => manage({ kind: "merge", label })}>
          <Merge size={14} aria-hidden /> Merge
        </Button>}
    </div>
    {suggestion && label && <div className="vox-speaker-suggestion">
      <div>
        <span className="vox-muted-copy">Suggested identity</span>
        <strong className="vox-person-line"><SpeakerAvatar name={suggestion.name} />{suggestion.name}</strong>
        <EvidenceChip evidence={[stats?.suggestion_segment ?? suggestion.segment]} segments={segments} onJump={onJump} />
      </div>
      <div className="vox-speaker-actions">
        <Button variant="ghost" size="small" onClick={() => manage({ kind: "dismiss", label })}>
          <X size={14} aria-hidden />Dismiss
        </Button>
        <Button size="small" onClick={() => manage({ kind: "rename", label, suggestion: suggestion.name })}>
          <UserRoundCheck size={14} aria-hidden />Review name
        </Button>
      </div>
    </div>}
  </article>;
}

type Props = {
  speakers: MeetingSpeaker[] | undefined;
  loading: boolean;
  error: Error | null;
  segments: Transcript["segments"];
  onRetry: () => void;
  onJump: (reference: number) => void;
};

export default function SpeakersTab({
  speakers,
  loading,
  error,
  segments,
  onRetry,
  onJump,
}: Props) {
  const { people } = useSpeakers();
  const stats = new Map(speakers?.map(s => [s.label ?? "", s] as const));
  function profile(person: Identity) {
    const primary = stats.get(person.label);
    if (!primary || person.labels.length === 1) return primary;
    const linked = person.labels.map(label => stats.get(label));
    // Tasks are already transferred by the merge endpoint. Only add speaking time.
    const duration = linked.reduce((total, item) => total + (item?.duration_ms ?? 0), 0);
    const total = (speakers ?? []).reduce((sum, item) => sum + item.duration_ms, 0);
    return { ...primary, duration_ms: duration, percentage: total ? Math.round(duration * 1000 / total) / 10 : 0 };
  }
  if (loading && !speakers && !people.length) {
    return (
      <div className="vox-tab-skeleton" aria-label="Loading speakers">
        <Skeleton className="h-20 rounded-xl" />
        <LoadingSpinner label="Loading speaker details…" />
      </div>
    );
  }

  if (error && !speakers && !people.length) {
    return (
      <div className="vox-inline-error" role="alert">
        <span>{error.message}</span>
        <Button variant="secondary" size="small" onClick={onRetry}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="vox-speakers-tab">
      <header className="vox-tab-heading">
        <div>
          <span className="vox-eyebrow">{people.filter(p => p.confirmed).length} of {people.length} confirmed</span>
          <h2><Users size={19} aria-hidden="true" /> Speakers</h2>
        </div>
        <div className="vox-person-stack" aria-hidden="true">
          {people.slice(0, 4).map(person => <SpeakerAvatar key={person.label} name={person.name} />)}
          {people.length > 4 && <small>+{people.length - 4}</small>}
        </div>
      </header>
      {error && <div className="vox-inline-error" role="alert">{error.message}
        <Button size="small" onClick={onRetry}>Retry statistics</Button></div>}
      {people.length ? (
        <div className="vox-speaker-list">
          {people.map(person => (
            <SpeakerCard
              key={person.label}
              person={person}
              stats={profile(person)}
              segments={segments}
              onJump={onJump}
            />
          ))}
        </div>
      ) : (
        <p className="vox-muted-copy">No speaker information is available.</p>
      )}
    </div>
  );
}
