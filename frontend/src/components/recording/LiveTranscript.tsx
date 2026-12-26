import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowDown, AudioLines } from "lucide-react";
import LiveTranscriptTurn from "./LiveTranscriptTurn";
import type {
  SpeakerTone,
  TurnDisplay,
} from "./LiveTranscriptTurn";
import { useAppearance } from "../../hooks/appearance";
import { useTranscriptFollow } from "../../hooks/useTranscriptFollow";
import { formatRecordingTime } from "../../utils/recording";
import type {
  LiveTurn,
  RecordingStatus,
  SavedTranscript,
  SavedTranscriptSegment,
} from "./types";

type Props = {
  previous: SavedTranscript | null;
  turns: LiveTurn[];
  resumed: boolean;
  status: RecordingStatus;
};

function fallbackSpeakerName(raw: string | null): string {
  const cleaned = raw?.trim();
  if (!cleaned) {
    return "Unknown speaker";
  }
  return /^speaker\b/i.test(cleaned) ? cleaned : `Speaker ${cleaned}`;
}

function canonicalSpeaker(raw: string | null, confirmedName?: string): string {
  if (confirmedName) {
    return confirmedName;
  }
  return raw?.trim() || "unknown";
}

function hashTone(value: string): SpeakerTone {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (Math.abs(hash) % 5) as SpeakerTone;
}

function avatarInitial(displayName: string, raw: string | null): string {
  if (displayName === "Unknown speaker") {
    return "?";
  }
  const source =
    raw?.trim() || displayName.replace(/^speaker\s+/i, "").trim();
  const first = Array.from(source).find((character) => /[\p{L}\p{N}]/u.test(character));
  return first ? first.toUpperCase() : "?";
}

function savedTimestamp(segment: SavedTranscriptSegment): string | null {
  if (segment.has_timing === false) {
    return null;
  }
  if (typeof segment.start !== "number" || !Number.isFinite(segment.start)) {
    return null;
  }
  const hasEnd =
    typeof segment.end === "number" &&
    Number.isFinite(segment.end) &&
    segment.end > segment.start;
  if (segment.start <= 0 && !hasEnd) {
    return null;
  }
  return formatRecordingTime(Math.floor(segment.start / 1000));
}

function savedSpeaker(
  segment: SavedTranscriptSegment,
): { name: string; tone: SpeakerTone; initial: string } {
  const raw = segment.speaker?.trim() || null;
  const label = segment.label?.trim() || null;
  const confirmedName = segment.confirmed && raw ? raw : undefined;
  const name = confirmedName ?? fallbackSpeakerName(label ?? raw);
  const canonical = canonicalSpeaker(label ?? raw, confirmedName);
  return {
    name,
    tone: hashTone(canonical),
    initial: avatarInitial(name, confirmedName ? raw : (label ?? raw)),
  };
}

function emptyMessage(status: RecordingStatus): string {
  switch (status) {
    case "requesting_permission":
      return "Preparing your microphone…";
    case "connecting":
      return "Connecting to live transcription…";
    case "paused":
      return "Recording is paused. Resume to continue the transcript.";
    case "stopping":
    case "finalizing":
      return "Finishing your transcript…";
    case "interrupted":
      return "Recording was interrupted. Your saved transcript is preserved.";
    default:
      return "Listening… The transcript will appear as people speak.";
  }
}

export default function LiveTranscript({
  previous,
  turns,
  resumed,
  status,
}: Props) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  const savedSegments = previous?.segments ?? [];
  const confirmedNames = new Map<string, string>();
  for (const segment of savedSegments) {
    if (
      segment.confirmed &&
      segment.label &&
      segment.speaker &&
      segment.label !== segment.speaker
    ) {
      confirmedNames.set(segment.label, segment.speaker);
    }
  }

  const savedRows: TurnDisplay[] = savedSegments.map((segment) => {
    const speaker = savedSpeaker(segment);
    return {
      key: `saved-${segment.id}`,
      speakerName: speaker.name,
      avatarInitial: speaker.initial,
      tone: speaker.tone,
      timestamp: savedTimestamp(segment),
      text: segment.text,
      partial: false,
      live: false,
    };
  });

  const visibleLiveTurns = turns
    .filter((turn) => turn.text.trim().length > 0)
    .sort((left, right) => left.id - right.id);

  const liveRows: TurnDisplay[] = visibleLiveTurns.map((turn) => {
    const raw = turn.speaker?.trim() || null;
    const confirmedName = raw ? confirmedNames.get(raw) : undefined;
    const name = confirmedName ?? fallbackSpeakerName(raw);
    const canonical = canonicalSpeaker(raw, confirmedName);
    return {
      key: `live-${turn.id}`,
      speakerName: name,
      avatarInitial: avatarInitial(name, raw),
      tone: hashTone(canonical),
      timestamp: null,
      text: turn.text,
      partial: !turn.final,
      live: true,
    };
  });

  const finalizedCount = visibleLiveTurns.filter((turn) => turn.final).length;
  const {
    scrollRef,
    contentRef,
    following,
    newFinalized,
    jumpToLatest,
  } = useTranscriptFollow({
    enabled: true,
    itemCount: savedRows.length + liveRows.length + (resumed ? 1 : 0),
    finalizedCount,
    reduceMotion,
  });

  const hasRows = savedRows.length > 0 || liveRows.length > 0;

  return (
    <div className="vox-rec-transcript-shell">
      <div
        ref={scrollRef}
        className="vox-rec-transcript-scroll"
        role="log"
        aria-live="polite"
        aria-relevant="additions text"
        aria-label="Live transcript"
        tabIndex={0}
      >
        <div ref={contentRef} className="vox-rec-transcript-content">
          {savedRows.map((row) => (
            <LiveTranscriptTurn key={row.key} turn={row} />
          ))}

          {resumed && (
            <div className="vox-rec-resumed-divider">
              <span aria-hidden="true" />
              <span>Recording resumed</span>
              <span aria-hidden="true" />
            </div>
          )}

          {liveRows.map((row) => (
            <LiveTranscriptTurn key={row.key} turn={row} />
          ))}

          {!hasRows && (
            <div className="vox-rec-transcript-empty">
              <AudioLines size={20} strokeWidth={1.6} aria-hidden="true" />
              <p>{emptyMessage(status)}</p>
            </div>
          )}
        </div>
      </div>

      <div className="vox-rec-jump-wrap">
        <AnimatePresence initial={false}>
          {!following && (
            <motion.button
              type="button"
              className="vox-rec-jump"
              onClick={jumpToLatest}
              initial={reduceMotion ? false : { opacity: 0, y: 8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 8, scale: 0.96 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
              }
              aria-label={
                newFinalized > 0
                  ? `Jump to latest transcript, ${newFinalized} new finalized ${newFinalized === 1 ? "turn" : "turns"}`
                  : "Jump to latest transcript"
              }
            >
              <ArrowDown size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>Jump to latest</span>
              {newFinalized > 0 && (
                <span className="vox-rec-jump-count">{newFinalized}</span>
              )}
            </motion.button>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
