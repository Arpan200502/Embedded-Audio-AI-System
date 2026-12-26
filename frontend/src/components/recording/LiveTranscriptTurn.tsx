import type { CSSProperties } from "react";

export type SpeakerTone = 0 | 1 | 2 | 3 | 4;

export type TurnDisplay = {
  key: string;
  speakerName: string;
  avatarInitial: string;
  tone: SpeakerTone;
  timestamp: string | null;
  text: string;
  partial: boolean;
  live: boolean;
};

type Props = {
  turn: TurnDisplay;
};

export default function LiveTranscriptTurn({ turn }: Props) {
  const className = [
    "vox-rec-turn",
    turn.live ? "vox-rec-turn-live" : "vox-rec-turn-saved",
    turn.partial ? "vox-rec-turn-partial" : "vox-rec-turn-final",
  ].join(" ");

  return (
    <article
      className={className}
      data-tone={turn.tone}
      style={{ "--vox-speaker-tone": turn.tone } as CSSProperties}
    >
      <span className="vox-rec-turn-avatar" aria-hidden="true">
        {turn.avatarInitial}
      </span>
      <div className="vox-rec-turn-body">
        <div className="vox-rec-turn-meta">
          <span className="vox-rec-turn-speaker">{turn.speakerName}</span>
          {turn.timestamp && (
            <span className="vox-rec-turn-time">{turn.timestamp}</span>
          )}
        </div>
        <p className="vox-rec-turn-text">
          {turn.text}
          {turn.partial && (
            <>
              <span className="vox-rec-typing" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <span className="vox-rec-sr-only">Transcribing</span>
            </>
          )}
        </p>
      </div>
    </article>
  );
}
