import { voxMotion } from "../../config/motion";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { motion, MotionConfig } from "motion/react";
import { ChevronDown, ChevronUp, Copy, Ellipsis, History, ListPlus, LocateFixed,
  Pencil, Play, RotateCcw, ScanText, Search, TextQuote, Users, UserRoundPen, UserRoundCog, X } from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import { useSpeakers } from "../speakers/directory";
import { SpeakerAvatar } from "../speakers/SpeakerAvatar";
import { getSystemStatus } from "../../api/system";
import { formatDuration } from "../../utils/format";
import { confidence, describe, search, timed } from "./model";
import type { Row, Token } from "./model";
import { Playback, Popup, Reading } from "./Reading";
import { reveal } from "./readingUtils";
import { useCorrections } from "./Corrections";
import "./transcript.css";

type Props = {
  id: string; data?: Transcript; evidence: { id: string } | null;
  children: ReactNode; audioAvailable: boolean; reduce: boolean;
  seek: (ms: number, play?: boolean) => void;
};
type Menu = { anchor: HTMLElement } & (
  { kind: "speakers" | "options" } |
  { kind: "segment"; row: Row; selection: string } |
  { kind: "word"; token: Token; row: Row }
);
const stamp = (row: Row) => timed(row.segment) ? formatDuration(row.segment.start / 1000) : "Untimed";

export default function TranscriptPanel({ id, data, evidence, children, audioAvailable, reduce, seek }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [menu, open] = useState<Menu | null>(null);
  const { manage, identities, originals } = useSpeakers();
  const [selectedLabel, setFilter] = useState<string | null>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [review, setReview] = useState<number | null>(null);
  const [flash, setFlash] = useState("");
  const [notice, notify] = useState("");
  const [timestamps, setTimestamps] = useState(true);
  const [highlight, setHighlight] = useState(true);
  const [following, follow] = useState(true);
  const [jump, setJump] = useState(0);
  const beforeReview = useRef(0);
  const [startedWithReviewItems, setStartedWithReviewItems] = useState(false);
  const [processedEvidence, setProcessedEvidence] = useState<Props["evidence"]>(null);
  const selection = useRef({ id: "", text: "" });
  const status = useQuery({ queryKey: ["system-status"], queryFn: ({ signal }) => getSystemStatus(signal) });
  const threshold = status.data?.confidence_threshold;
  const rows = useMemo(() => {
    const names = new Map<string, string>();
    for (const [label, person] of identities) names.set(label, person.name);
    return (data?.segments ?? []).map(s => {
      const row = describe(s, names, threshold);
      return { ...row, label: identities.get(row.label)?.label ?? row.label };
    });
  }, [data?.segments, identities, threshold]);
  const filter = selectedLabel === null ? null : identities.get(selectedLabel)?.label ?? null;
  const evidenceRow = evidence ? rows.find(r => r.segment.id === evidence.id) : undefined;
  if (evidence && evidence !== processedEvidence && evidenceRow) {
    const clearFilter = filter !== null && evidenceRow.label !== filter;
    setProcessedEvidence(evidence);
    setReview(null);
    setQuery(null);
    setFlash(evidenceRow.segment.id);
    follow(false);
    if (clearFilter) {
      setFilter(null);
      notify("Speaker filter cleared to show evidence.");
    }
  }
  const groups = useMemo(() => {
    const result = new Map<string, { row: Row; count: number }>();
    for (const row of rows) {
      const group = result.get(row.label);
      if (group) group.count++;
      else result.set(row.label, { row, count: 1 });
    }
    return Array.from(result.values());
  }, [rows]);
  const visible = useMemo(() => filter === null ? rows : rows.filter(r => r.label === filter), [filter, rows]);
  const timeline = useMemo(() => visible.filter(r => timed(r.segment))
    .map(row => ({ row, start: row.segment.start, end: row.segment.end }))
    .sort((a,b) => a.start - b.start), [visible]);
  const flagged = useMemo(() => visible.filter(r => r.review), [visible]);
  const hasConfidence = useMemo(() => visible.some(r => r.available), [visible]);
  const matches = useMemo(() => search(visible, query ?? ""), [visible, query]);
  const active = Math.max(0, Math.min(index, matches.ids.length - 1));
  const position = Math.max(0, Math.min(review ?? 0, flagged.length - 1));
  const reviewing = review !== null;
  const target = reviewing ? flagged[position]?.segment.id : undefined;
  const corrections = useCorrections(id, rows, notify, reduce);
  const draftId = corrections.draft?.id;
  const paused = !!draftId || reviewing || query !== null || !!menu;
  const canAssess = !!flagged.length || (hasConfidence && confidence(threshold));
  const labels = canAssess ? "Review " + flagged.length + " segments" :
    hasConfidence ? "Confidence threshold unavailable" : "Confidence metadata unavailable";
  const focusRow = useCallback((key: string) => {
    const root = box.current;
    const el = root?.querySelector('[data-segment-id="' + CSS.escape(key) + '"]');
    if (root && el) reveal(root, el, reduce);
  }, [reduce]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => notify(""), 3400);
    return () => clearTimeout(timer);
  }, [notice]);

  const handled = useRef<Props["evidence"]>(null);
  useLayoutEffect(() => {
    if (!evidence || handled.current === evidence) return;
    const row = evidenceRow;
    if (!row) return;
    handled.current = evidence;
    if (!draftId && audioAvailable && timed(row.segment)) seek(row.segment.start, true);
  }, [evidence, evidenceRow, audioAvailable, draftId, seek]);
  useEffect(() => {
    if (!flash) return;
    focusRow(flash);
    const timer = window.setTimeout(() => setFlash(""), 1800);
    return () => clearTimeout(timer);
  }, [flash, evidence, focusRow]);
  useEffect(() => {
    if (target) focusRow(target);
  }, [target, focusRow, review]);
  useEffect(() => {
    const root = box.current;
    const mark = root?.querySelector('[data-match="' + active + '"]');
    if (root && mark && !reviewing && !draftId) reveal(root, mark, reduce);
  }, [matches, active, reduce, reviewing, draftId]);
  useEffect(() => {
    function remember() {
      const selected = window.getSelection();
      if (!selected?.rangeCount || selected.isCollapsed) return;
      const parent = selected.getRangeAt(0).commonAncestorContainer;
      const text = (parent instanceof Element ? parent : parent.parentElement)?.closest(".tx-text");
      const row = text?.closest<HTMLElement>("[data-segment-id]");
      selection.current = { id: row?.dataset.segmentId ?? "", text: selected.toString().trim() };
    }
    document.addEventListener("selectionchange", remember);
    return () => document.removeEventListener("selectionchange", remember);
  }, []);

  function choose(label: string | null) {
    setFilter(label);
    setIndex(0);
    setReview(null);
    if (box.current) box.current.scrollTop = 0;
  }
  function startReview() {
    if (reviewing) return;
    setStartedWithReviewItems(flagged.length > 0);
    beforeReview.current = box.current?.scrollTop ?? 0;
    setQuery(null);
    setReview(0);
  }
  function stopReview() {
    setReview(null);
    if (box.current) box.current.scrollTop = beforeReview.current;
  }
  function move(step: number) {
    const length = matches.ids.length;
    if (length) setIndex((active + step + length) % length);
  }
  function resume() {
    follow(true);
    setJump(n => n + 1);
  }
  async function copy(items: Row[]) {
    try {
      const value = items.map(row => (timestamps && timed(row.segment) ? "[" + stamp(row) + "] " : "") +
        row.name + "\n" + row.segment.text).join("\n\n") || data?.text;
      if (!value) throw new Error();
      await navigator.clipboard.writeText(value);
      notify("Copied");
    } catch { notify("Could not copy. Check clipboard permissions."); }
  }
  function segmentMenu(row: Row, anchor: HTMLElement) {
    const selected = selection.current;
    const text = selected.id === row.segment.id && row.segment.text.includes(selected.text) ? selected.text : "";
    selection.current = { id: "", text: "" };
    open({ kind: "segment", row, anchor, selection: text });
  }
  const wordAction = useCallback((token: Token, anchor: HTMLElement) => {
    const key = anchor.closest<HTMLElement>("[data-segment-id]")?.dataset.segmentId;
    const row = visible.find(r => r.segment.id === key);
    if (!row || draftId) return;
    if (highlight && token.low) open({ kind: "word", token, anchor, row });
    else if (audioAvailable && row.timeline.includes(token)) seek(token.start, true);
  }, [draftId, visible, highlight, audioAvailable, seek]);

  const reviewButton = <button title={labels} aria-label={labels} onClick={startReview}
    disabled={!!draftId}><ScanText />{canAssess ? flagged.length : "–"}</button>;
  const filterButton = <button title="Filter speakers" aria-label="Filter speakers"
    disabled={!!draftId} aria-pressed={filter !== null}
    onClick={e => open({ kind: "speakers", anchor: e.currentTarget })}><Users /></button>;
  return <MotionConfig reducedMotion={reduce ? "always" : "user"}>
    <section className="vox-meeting-panel vox-transcript-panel tx" data-reduce={reduce}>
      <header>
        <div className="tx-bar">
          <TextQuote /><h2>Transcript</h2>
          {!!rows.length && <small>{visible.length}</small>}
          <span className="tx-space" />
          {!!rows.length && <>
            <button aria-label="Search transcript" title="Search transcript" disabled={!!draftId}
              onClick={() => { setReview(null); setQuery(query === null ? "" : null); setIndex(0); }}><Search /></button>
            <div className="tx-wide">{filterButton}{reviewButton}</div>
          </>}
          {data && <button aria-label="More transcript actions" title="More transcript actions"
            onClick={e => open({ kind: "options", anchor: e.currentTarget })}><Ellipsis /></button>}
        </div>
        {filter !== null && <div className="tx-bar">
          {visible[0]?.name ?? filter} <button disabled={!!draftId} onClick={() => choose(null)}>Clear filter <X /></button>
        </div>}
        {query !== null && <motion.div className="tx-bar tx-search" initial={reduce ? false : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }} transition={reduce ? { duration: 0 } : voxMotion.panel}
          onKeyDown={e => { if (e.key === "Escape") setQuery(null); }}>
          <input autoFocus value={query} placeholder="Find in transcript" aria-label="Find in transcript"
            onChange={e => { setQuery(e.target.value); setIndex(0); }}
            onKeyDown={e => { if (e.key === "Enter") move(e.shiftKey ? -1 : 1); }} />
          {!!query && <button title="Clear search" aria-label="Clear search" onClick={() => setQuery("")}><X /></button>}
          {!!query && <span role="status">{matches.ids.length ? (active + 1) + " of " + matches.ids.length + " matches"
            : "No matches in the current transcript view."}</span>}
          <button aria-label="Previous match" disabled={!matches.ids.length} onClick={() => move(-1)}><ChevronUp /></button>
          <button aria-label="Next match" disabled={!matches.ids.length} onClick={() => move(1)}><ChevronDown /></button>
          <button onClick={() => setQuery(null)}>Close</button>
        </motion.div>}
        {reviewing && <div className="tx-bar">
          <span role="status">{flagged.length ? "Reviewing " + (position + 1) + " of " + flagged.length :
            canAssess || startedWithReviewItems ? "No remaining segments need review." : labels}</span>
          <button aria-label="Previous segment" disabled={!position || !!draftId} onClick={() => setReview(position - 1)}><ChevronUp /></button>
          <button aria-label="Next segment" disabled={position + 1 >= flagged.length || !!draftId} onClick={() => setReview(position + 1)}><ChevronDown /></button>
          <button onClick={stopReview}>Exit review</button>
        </div>}
        {!audioAvailable && data && <small>Audio unavailable</small>}
        {data && rows.length > 0 && !canAssess && !reviewing && <small> · {labels}</small>}
        {notice && <div role="status" className="tx-notice">{notice}</div>}
      </header>
      <div ref={box} className="vox-panel-body" tabIndex={0} aria-label="Transcript segments"
        onWheel={e => { if (e.deltaY) follow(false); }} onTouchMove={() => follow(false)}
        onPointerDown={e => {
          if (e.target === box.current) follow(false);
          if (!(e.target as Element).closest("button")) selection.current = { id: "", text: "" };
        }}
        onKeyDown={e => {
          if (["PageUp","PageDown","Home","End","ArrowDown","ArrowUp"].includes(e.key)) follow(false);
        }}>
        {children}
        {data && !rows.length && <p className="tx-text">{data.text || "No speech detected."}</p>}
        {draftId && !visible.some(r => r.segment.id === draftId) && corrections.editor}
        {visible.map(row => {
          const { segment: s } = row;
          const editing = draftId === s.id;
          return <article key={s.id} data-segment-id={s.id}
            className={"tx-row" + (flash === s.id || target === s.id ? " tx-focus" : "")}>
            <div className="tx-bar">
              <SpeakerAvatar name={row.name} /><strong>{row.name}</strong>
              {timestamps && <small className="font-mono">{stamp(row)}</small>}
              {s.edited && <small className="tx-edited">Edited</small>}
              <span className="tx-space" />
              {!editing && <>
                <button className="tx-hover" title="Play from here" aria-label="Play from here"
                  disabled={!timed(s) || !audioAvailable || !!draftId} onClick={() => seek(s.start, true)}><Play /></button>
                <button className="tx-hover" title="Edit transcript" aria-label="Edit transcript"
                  disabled={corrections.busy} onClick={() => corrections.edit(s)}><Pencil /></button>
                <button title="Segment actions" aria-label={"Segment actions for " + row.name + " " + stamp(row)}
                  onClick={e => segmentMenu(row, e.currentTarget)}><Ellipsis /></button>
              </>}
            </div>
            {editing ? corrections.editor : <Reading row={row} hits={matches.hits.get(s.id)}
              active={matches.ids[active] === s.id ? active : -1} highlight={highlight}
              audio={audioAvailable} onWord={wordAction} />}
          </article>;
        })}
      </div>
      <Playback box={box} timeline={timeline} reduce={reduce} jump={jump}
        enabled={audioAvailable && !draftId} follow={following && !paused} />
      {!following && !paused && audioAvailable && !!timeline.length &&
        <button className="tx-follow btn-secondary" onClick={resume}><LocateFixed />Follow playback</button>}
      {menu && <Popup anchor={menu.anchor} label={menu.kind + " actions"} close={() => open(null)}>
        {menu.kind === "options" && <>
          <button onClick={() => void copy(rows)}><Copy />Copy transcript</button>
          {filter !== null && <button onClick={() => void copy(visible)} disabled={!visible.length}><Copy />Copy filtered transcript</button>}
          <button onClick={() => setTimestamps(!timestamps)}>{timestamps ? "Hide" : "Show"} timestamps</button>
          <button aria-pressed={highlight} onClick={() => setHighlight(!highlight)}>Highlight uncertain words</button>
          <button aria-pressed={following} onClick={() => following ? follow(false) : resume()}>Follow playback</button>
          <button disabled={!!draftId} onClick={startReview}><ScanText />{canAssess ? labels : "Review uncertain segments"}</button>
          <button disabled={!!draftId} onClick={() => choose(null)}>All speakers</button>
          {groups.map(({ row, count }) => <button key={row.label} disabled={!!draftId}
            onClick={() => choose(row.label)}><SpeakerAvatar name={row.name} />{row.name}{row.label && row.name !== row.label ? " (" + row.label + ")" : ""} · {count}</button>)}
        </>}
        {menu.kind === "speakers" && <>
          <button aria-pressed={filter === null} onClick={() => choose(null)}>All speakers · {rows.length}</button>
          {groups.map(({ row, count }) => <button key={row.label} aria-pressed={filter === row.label}
            onClick={() => choose(row.label)}><SpeakerAvatar name={row.name} />{row.name}{row.label && row.name !== row.label ? " (" + row.label + ")" : ""} · {count}</button>)}
        </>}
        {menu.kind === "segment" && <>
          <button onClick={() => corrections.edit(menu.row.segment)}><Pencil />Edit transcript</button>
          {menu.row.label && <button disabled={!!draftId} onClick={() =>
            manage({ kind: "rename", label: menu.row.label })}><UserRoundPen />Name or rename speaker</button>}
          {Array.from(originals).some(label => label !== menu.row.label) &&
            <button disabled={!!draftId} onClick={() => manage({ kind: "assign",
              segmentId: menu.row.segment.id, label: menu.row.label })}><UserRoundCog />Change speaker</button>}
          {menu.row.segment.edited && menu.row.segment.original_speaker !== undefined &&
            (menu.row.segment.original_speaker ?? "") !== (menu.row.segment.label ?? menu.row.segment.speaker ?? "") &&
            <button disabled={!!draftId} onClick={() => manage({ kind: "restore",
              segmentId: menu.row.segment.id, label: menu.row.label })}><RotateCcw />Restore original speaker</button>}
          <button onClick={() => void copy([menu.row])}><Copy />Copy text</button>
          <button disabled={!timed(menu.row.segment) || !audioAvailable || !!draftId}
            onClick={() => seek(menu.row.segment.start, true)}><Play />Play from here</button>
          <button onClick={() => corrections.task(menu.row.segment, menu.selection)}><ListPlus />Create task</button>
          {menu.row.segment.edited && menu.row.segment.original_text != null &&
            menu.row.segment.original_text !== menu.row.segment.text && <>
            <button onClick={() => corrections.compare(menu.row.segment, false)}><History />View original</button>
            <button disabled={!!draftId} onClick={() => corrections.compare(menu.row.segment, true)}><RotateCcw />Restore original text</button>
          </>}
        </>}
        {menu.kind === "word" && <>
          <strong>{menu.token.text}</strong>
          {confidence(menu.token.confidence) && <p>Recognition confidence {Math.round(menu.token.confidence * 100)}%</p>}
          <p>This word may need review.</p>
          {audioAvailable && menu.row.timeline.includes(menu.token) && <>
            <button onClick={() => seek(menu.token.start, true)}><Play />Play this word</button>
            <button onClick={() => seek(Math.max(0, menu.token.start - 850), true)}><Play />Play with context</button>
          </>}
          <button onClick={() => corrections.edit(menu.row.segment)}><Pencil />Edit segment</button>
        </>}
      </Popup>}
      {corrections.dialogs}
    </section>
  </MotionConfig>;
}
