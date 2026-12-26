import { Play } from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import { formatDuration } from "../../utils/format";

type Props = {
  evidence: number[];
  segments: Transcript["segments"] | undefined;
  onJump: (reference: number) => void;
};

export default function EvidenceChip({
  evidence,
  segments,
  onJump,
}: Props) {
  if (!segments?.length || !evidence.length) {
    return null;
  }

  return (
    <span className="vox-evidence-list">
      {evidence.map((reference, index) => {
        const segment = segments[reference - 1];
        if (!segment) {
          return null;
        }

        const hasTiming = segment.has_timing !== false;
        const timestamp = hasTiming
          ? formatDuration(segment.start / 1000)
          : "Untimed";
        const quote = segment.text.trim().slice(0, 140);
        const accessibleLabel = hasTiming
          ? `Jump to transcript segment ${reference} at ${timestamp}: ${quote}`
          : `Jump to untimed transcript segment ${reference}: ${quote}`;

        return (
          <button
            key={`${reference}-${index}`}
            type="button"
            className="vox-evidence-chip"
            aria-label={accessibleLabel}
            onClick={() => onJump(reference)}
          >
            <Play size={12} fill="currentColor" aria-hidden="true" />
            <span>{timestamp}</span>
            {quote && (
              <span className="vox-evidence-tooltip" role="tooltip">
                {quote}
              </span>
            )}
          </button>
        );
      })}
    </span>
  );
}
