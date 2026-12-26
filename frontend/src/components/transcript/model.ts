import type { Transcript } from "../../api/transcripts";

export type Segment = Transcript["segments"][number];

type Word = NonNullable<Segment["words"]>[number];
export type Token = Word & { from: number; to: number; low: boolean };
export type Row = ReturnType<typeof describe>;
export type Hit = { from: number; to: number; index: number };

export function timed(item: { start: number; end: number; has_timing?: boolean }) {
  return item.has_timing !== false && Number.isFinite(item.start) &&
    Number.isFinite(item.end) && item.start >= 0 && item.end > item.start;
}

export function confidence(value: number | null | undefined): value is number {
  return value != null && value >= 0 && value <= 1 && Number.isFinite(value);
}

// Only annotate exact slices. Unmatched punctuation and spaces stay in the source.
function align(segment: Segment, threshold?: number) {
  const tokens: Token[] = [];
  let cursor = 0;
  for (const word of segment.words ?? []) {
    const text = word.text?.trim();
    if (!text) return [];
    const from = segment.text.indexOf(text, cursor);
    if (from < 0 || /[\p{L}\p{N}\p{M}]/u.test(segment.text.slice(cursor, from))) return [];
    cursor = from + text.length;
    tokens.push({ ...word, from, to: cursor,
      low: confidence(word.confidence) && confidence(threshold) && word.confidence < threshold });
  }
  return /[\p{L}\p{N}\p{M}]/u.test(segment.text.slice(cursor)) ? [] : tokens;
}

export function describe(segment: Segment, names: Map<string, string>, threshold?: number) {
  const label = segment.label ?? segment.speaker ?? "";
  const display = names.get(label) || segment.speaker || label;
  const name = !display ? "Unknown speaker" :
    !segment.confirmed && !names.has(label) && /^[A-Z]$/.test(display) ? "Speaker " + display : display;
  const corrected = segment.edited && segment.original_text !== segment.text;
  // The API clears current words after corrections. Never borrow original_words.
  const tokens = corrected ? [] : align(segment, threshold);
  const available = !corrected && (segment.words?.some(w => confidence(w.confidence)) ||
    confidence(segment.mean_word_confidence) || segment.review_recommended ||
    (segment.low_confidence_word_count ?? 0) > 0);
  const review = !!available && !!(segment.review_recommended ||
    (segment.low_confidence_word_count ?? 0) > 0 ||
    (confidence(threshold) && segment.words?.some(w => confidence(w.confidence) && w.confidence < threshold)) ||
    (confidence(threshold) && confidence(segment.mean_word_confidence) &&
      segment.mean_word_confidence < threshold));
  const timeline = timed(segment) ? tokens.filter(t => timed(t) && t.start >= segment.start &&
    t.end <= segment.end).sort((a,b) => a.start - b.start) : [];
  return { segment, label, name, tokens, available, review, timeline };
}

export function search(rows: Row[], query: string) {
  const hits = new Map<string, Hit[]>();
  const ids: string[] = [];
  if (query) {
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
    for (const { segment } of rows) {
      const matches: Hit[] = [];
      for (const match of segment.text.matchAll(pattern)) {
        matches.push({ from: match.index, to: match.index + match[0].length, index: ids.length });
        ids.push(segment.id);
      }
      if (matches.length) hits.set(segment.id, matches);
    }
  }
  return { hits, ids };
}

export function atTime<T extends { start: number; end: number }>(items: T[], ms: number) {
  let left = 0, right = items.length;
  while (left < right) {
    const middle = (left + right) >>> 1;
    if (items[middle].start <= ms) left = middle + 1;
    else right = middle;
  }
  const item = items[left - 1];
  return item && ms < item.end ? item : undefined;
}
