import { Users, UserRoundCheck, X } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  confirmSpeaker,
  dismissSpeakerSuggestion,
} from "../../api/intelligence";
import type { Transcript } from "../../api/transcripts";
import type { MeetingSpeaker } from "../../types/intelligence";
import { Button, LoadingSpinner, Skeleton } from "../ui/UI";
import EvidenceChip from "./EvidenceChip";

type SpeakerCardProps = {
  meetingId: string;
  speaker: MeetingSpeaker;
  segments: Transcript["segments"];
  onJump: (reference: number) => void;
};

function SpeakerCard({
  meetingId,
  speaker,
  segments,
  onJump,
}: SpeakerCardProps) {
  const cache = useQueryClient();
  const refresh = async () => {
    await Promise.all([
      cache.invalidateQueries({ queryKey: ["speakers", meetingId] }),
      cache.invalidateQueries({ queryKey: ["transcript", meetingId] }),
      cache.invalidateQueries({ queryKey: ["tasks", meetingId] }),
      cache.invalidateQueries({ queryKey: ["meeting", meetingId] }),
      cache.invalidateQueries({ queryKey: ["meetings"] }),
    ]);
  };
  const confirm = useMutation({
    mutationFn: () => {
      if (!speaker.label || !speaker.suggestion) {
        throw new Error("This speaker suggestion cannot be confirmed.");
      }
      return confirmSpeaker(
        meetingId,
        speaker.label,
        speaker.suggestion.name,
      );
    },
    onSuccess: refresh,
  });
  const dismiss = useMutation({
    mutationFn: () => {
      if (!speaker.label) {
        throw new Error("This speaker suggestion cannot be dismissed.");
      }
      return dismissSpeakerSuggestion(meetingId, speaker.label);
    },
    onSuccess: refresh,
  });
  const pending = confirm.isPending || dismiss.isPending;
  const error = confirm.error ?? dismiss.error;

  return (
    <article className="vox-speaker-item">
      <div className="vox-speaker-heading">
        <div>
          <span className="vox-eyebrow">
            {speaker.label || "Speaker"}
          </span>
          <h3>{speaker.name || "Unknown speaker"}</h3>
        </div>
        {speaker.confirmed && (
          <span className="vox-status-pill vox-status-confirmed">
            Confirmed
          </span>
        )}
      </div>
      <div className="vox-speaker-stats">
        <span>{speaker.segments} segments</span>
        <span>{Math.round(speaker.percentage)}% speaking time</span>
        <span>{speaker.task_count} linked tasks</span>
      </div>

      {speaker.suggestion && !speaker.confirmed && (
        <div className="vox-speaker-suggestion">
          <div>
            <span className="vox-muted-copy">Suggested identity</span>
            <strong>{speaker.suggestion.name}</strong>
            <EvidenceChip
              evidence={[speaker.suggestion_segment ?? speaker.suggestion.segment]}
              segments={segments}
              onJump={onJump}
            />
          </div>
          <div className="vox-speaker-actions">
            <Button
              variant="ghost"
              size="small"
              disabled={pending || !speaker.label}
              onClick={() => dismiss.mutate()}
            >
              <X size={14} aria-hidden="true" />
              Dismiss
            </Button>
            <Button
              variant="secondary"
              size="small"
              disabled={pending || !speaker.label}
              onClick={() => confirm.mutate()}
            >
              <UserRoundCheck size={14} aria-hidden="true" />
              {confirm.isPending ? "Confirming…" : "Confirm"}
            </Button>
          </div>
        </div>
      )}
      {error && <p className="vox-form-error" role="alert">{error.message}</p>}
    </article>
  );
}

type Props = {
  meetingId: string;
  speakers: MeetingSpeaker[] | undefined;
  loading: boolean;
  error: Error | null;
  segments: Transcript["segments"];
  onRetry: () => void;
  onJump: (reference: number) => void;
};

export default function SpeakersTab({
  meetingId,
  speakers,
  loading,
  error,
  segments,
  onRetry,
  onJump,
}: Props) {
  if (loading && !speakers) {
    return (
      <div className="vox-tab-skeleton" aria-label="Loading speakers">
        <Skeleton className="h-20 rounded-xl" />
        <LoadingSpinner label="Loading speaker details…" />
      </div>
    );
  }

  if (error && !speakers) {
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
          <span className="vox-eyebrow">Meeting workspace</span>
          <h2><Users size={19} aria-hidden="true" /> Speakers</h2>
        </div>
      </header>
      {error && <p className="vox-form-error" role="alert">{error.message}</p>}
      {speakers?.length ? (
        <div className="vox-speaker-list">
          {speakers.map((speaker) => (
            <SpeakerCard
              key={speaker.label ?? "unknown"}
              meetingId={meetingId}
              speaker={speaker}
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
