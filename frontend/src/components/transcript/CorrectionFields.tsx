import { useLayoutEffect, useRef } from "react";
import type { Draft } from "./Corrections";

export function ComparisonText({ before, after }: { before: string; after: string }) {
  // Keep separators in the source so the comparison remains selectable verbatim.
  const split = (text: string) => text.match(/[\p{L}\p{M}\p{N}]+|\s+|[^\s\p{L}\p{M}\p{N}]+/gu) ?? [];
  const a = split(before);
  const b = split(after);
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const version = (parts: string[], end: number) => (
    <p className="tx-text">{parts.slice(0, start).join("")}
      {end > start && <mark>{parts.slice(start, end).join("")}</mark>}
      {parts.slice(end).join("")}</p>
  );
  return <div className="tx-versions">
    <section>
      <h3>Original transcription</h3>
      {version(a, endA)}
    </section>
    <section>
      <h3>Current transcription</h3>
      {version(b, endB)}
    </section>
  </div>;
}

export function DraftField({ draft, disabled, update, cancel, save }: {
  draft: Draft; disabled: boolean; update: (text: string) => void;
  cancel: () => void; save: () => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  useLayoutEffect(() => {
    const el = field.current!;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + 4 + "px";
  }, [draft.text]);
  return <textarea ref={field} rows={1} className="vox-input" aria-label="Edit transcript"
    value={draft.text} disabled={disabled} onChange={e => update(e.target.value)}
    onKeyDown={e => {
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") cancel();
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        save();
      }
    }} />;
}
