import { memo, useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { useAudioPlayer } from "../audio/audioPlayerContext";
import { atTime, timed } from "./model";
import type { Hit, Row, Token } from "./model";
import { reveal, sliceText } from "./readingUtils";

type TimedRow = { start: number; end: number; row: Row };
export function Playback({ box, timeline, follow, reduce, jump, enabled }: {
  box: RefObject<HTMLDivElement | null>; timeline: TimedRow[];
  follow: boolean; reduce: boolean; jump: number; enabled: boolean;
}) {
  const { audioRef, audioRevision } = useAudioPlayer();
  const lastJump = useRef(jump);
  useEffect(() => {
    const audio = audioRef.current;
    const root = box.current;
    if (!audio || !root || !enabled) return;
    let frame = 0;
    let active: Row | undefined;
    let spoken: Token | undefined;
    let article: Element | null = null;
    let span: Element | null = null;
    // Read the island's clock directly. Only boundary changes touch the DOM.
    function update() {
      if (!audio || !root) return;
      const ms = audio.currentTime * 1000; // ASR offsets already include resumed sessions.
      const row = audio.ended ? undefined : atTime(timeline, ms)?.row;
      const word = row && atTime(row.timeline, ms);
      const force = lastJump.current !== jump;
      lastJump.current = jump;
      if (active !== row || force || (row && !article?.isConnected)) {
        article?.classList.remove("tx-playing");
        active = row;
        article = row ? root.querySelector('[data-segment-id="' + CSS.escape(row.segment.id) + '"]') : null;
        article?.classList.add("tx-playing");
        if (article && follow && (force || !audio.paused) && !window.getSelection()?.toString())
          reveal(root, article, reduce, !force);
      }
      if (spoken !== word || (word && !span?.isConnected)) {
        span?.classList.remove("tx-spoken");
        spoken = word;
        span = word ? article?.querySelector('[data-word="' + word.from + '"]') ?? null : null;
        span?.classList.add("tx-spoken");
      }
      cancelAnimationFrame(frame);
      if (!audio.paused && !audio.ended) frame = requestAnimationFrame(update);
    }
    const events = ["play", "playing", "pause", "seeking", "seeked", "ended", "loadedmetadata"];
    events.forEach(event => audio.addEventListener(event, update));
    update();
    return () => {
      events.forEach(event => audio.removeEventListener(event, update));
      cancelAnimationFrame(frame);
      article?.classList.remove("tx-playing");
      span?.classList.remove("tx-spoken");
    };
  }, [audioRef, audioRevision, box, enabled, follow, jump, reduce, timeline]);
  return null;
}



export const Reading = memo(function Reading({ row, hits, active, highlight, audio, onWord }: {
  row: Row; hits?: Hit[]; active: number; highlight: boolean; audio: boolean;
  onWord: (word: Token, anchor: HTMLElement) => void;
}) {
  const { segment, tokens } = row;
  const pieces: ReactNode[] = [];
  let cursor = 0, match = 0, first = true;
  for (const token of tokens) {
    const before = sliceText(segment.text, token.from, hits, cursor, match, active);
    pieces.push(...before.result);
    cursor = before.cursor;
    match = before.match;
    const word = sliceText(segment.text, token.to, hits, cursor, match, active);
    cursor = word.cursor;
    match = word.match;
    const low = highlight && token.low;
    const playable = audio && timed(segment) && timed(token) &&
      token.start >= segment.start && token.end <= segment.end;
    const interactive = low || playable;
    const tab = interactive && first;
    if (interactive) first = false;
    pieces.push(<span key={token.from} data-word={token.from}
      className={low ? "tx-low" : undefined}
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? tab ? 0 : -1 : undefined}
      title={low && token.confidence != null
        ? "Recognition confidence " + Math.round(token.confidence * 100) + "% · May need review"
        : playable ? "Play word · Use arrow keys to move between words" : undefined}
      onClick={interactive ? e => {
        if (!window.getSelection()?.toString()) onWord(token, e.currentTarget);
      } : undefined}
      onKeyDown={interactive ? e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onWord(token, e.currentTarget);
        } else if (["ArrowRight","ArrowLeft"].includes(e.key)) {
          e.preventDefault();
          const words = Array.from(e.currentTarget.parentElement!.querySelectorAll<HTMLElement>('[role="button"]'));
          words[words.indexOf(e.currentTarget) + (e.key === "ArrowRight" ? 1 : -1)]?.focus();
        }
      } : undefined}>{word.result}</span>);
  }
  const rest = sliceText(segment.text, segment.text.length, hits, cursor, match, active);
  return <p className="tx-text">{pieces}{rest.result}</p>;
});

export function Popup({ anchor, close, children, label }: {
  anchor: HTMLElement; close: () => void; children: ReactNode; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    const rect = anchor.getBoundingClientRect();
    el.showPopover();
    el.style.left = Math.max(8, Math.min(rect.right - el.offsetWidth, innerWidth - el.offsetWidth - 8)) + "px";
    el.style.top = Math.max(8, rect.bottom + el.offsetHeight + 8 > innerHeight
      ? rect.top - el.offsetHeight - 4 : rect.bottom + 4) + "px";
    el.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    return () => { el.hidePopover(); if (document.activeElement === document.body) anchor.focus({ preventScroll: true }); };
  }, [anchor]);
  return <div ref={ref} popover="auto" role="dialog" aria-label={label} className="tx-popup"
    onToggle={e => { if (e.newState === "closed" && !e.currentTarget.matches(":popover-open")) close(); }}
    onClick={e => { if ((e.target as Element).closest("button")) close(); }}>
    {children}
  </div>;
}
