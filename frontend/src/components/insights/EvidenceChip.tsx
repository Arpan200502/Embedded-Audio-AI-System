import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
  const [preview, setPreview] = useState<{ anchor: HTMLButtonElement; quote: string } | null>(null);
  const tooltip = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const tip = tooltip.current;
    if (!preview || !tip) return;
    const rect = preview.anchor.getBoundingClientRect();
    const margin = 10;
    const gap = 8;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const centered = rect.left + (rect.width - tip.offsetWidth) / 2;
    const above = rect.top - gap - tip.offsetHeight;
    const top = above >= margin ? above : rect.bottom + gap;
    tip.style.left = Math.max(margin, Math.min(centered, width - tip.offsetWidth - margin)) + "px";
    tip.style.top = Math.max(margin, Math.min(top, height - tip.offsetHeight - margin)) + "px";

    const hide = () => setPreview(null);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
      window.removeEventListener("keydown", escape);
    };
  }, [preview]);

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
        const text = segment.text.trim();
        const quote = text.length > 140 ? text.slice(0, 140).trimEnd() + "…" : text;
        const accessibleLabel = hasTiming
          ? `Jump to transcript segment ${reference} at ${timestamp}: ${quote}`
          : `Jump to untimed transcript segment ${reference}: ${quote}`;

        return (
          <button
            key={`${reference}-${index}`}
            type="button"
            className="vox-evidence-chip"
            aria-label={accessibleLabel}
            onPointerEnter={event => {
              if (quote && event.pointerType !== "touch") setPreview({ anchor: event.currentTarget, quote });
            }}
            onPointerLeave={() => setPreview(null)}
            onFocus={event => {
              if (quote && event.currentTarget.matches(":focus-visible")) {
                setPreview({ anchor: event.currentTarget, quote });
              }
            }}
            onBlur={() => setPreview(null)}
            onClick={() => { setPreview(null); onJump(reference); }}
          >
            <Play size={12} fill="currentColor" aria-hidden="true" />
            <span>{timestamp}</span>
          </button>
        );
      })}
      {/* Render outside the scrolling panel and its clipping and stacking contexts. */}
      {preview && createPortal(
        <span ref={tooltip} className="vox-evidence-tooltip" role="tooltip">
          {preview.quote}
        </span>,
        document.body,
      )}
    </span>
  );
}
