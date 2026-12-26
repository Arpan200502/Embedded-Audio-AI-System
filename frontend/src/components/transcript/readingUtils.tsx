import type { ReactNode } from "react";
import type { Hit } from "./model";

export function reveal(box: HTMLElement, target: Element, reduce: boolean, follow = false) {
  const bounds = box.getBoundingClientRect();
  const rect = target.getBoundingClientRect();
  if (follow && rect.top >= bounds.top + 8 && rect.bottom <= bounds.bottom - 12) return;
  box.scrollTo({ top: box.scrollTop + rect.top - bounds.top -
    Math.max(8, (box.clientHeight - rect.height) / 2), behavior: reduce ? "auto" : "smooth" });
}

export function sliceText(
  text: string, end: number, hits: Hit[] | undefined, cursor: number, match: number, active: number,
) {
  const result: ReactNode[] = [];
  while (cursor < end) {
    const hit = hits?.[match];
    const inside = hit && cursor >= hit.from;
    const stop = hit ? Math.min(end, inside ? hit.to : hit.from) : end;
    const value = text.slice(cursor, stop);
    result.push(inside ? <mark key={cursor} data-match={hit.index}
      className={hit.index === active ? "tx-current" : ""}>{value}</mark> : value);
    cursor = stop;
    if (hit && cursor === hit.to) match++;
  }
  return { result, cursor, match };
}
