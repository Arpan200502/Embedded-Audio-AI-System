import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { assignSpeaker, confirmSpeaker, dismissSpeakerSuggestion, mergeSpeakers } from "../../api/intelligence";
import { getErrorRetryAfterSeconds } from "../../utils/processing";
import { Button, TextInput } from "../ui/UI";
import { Dialog } from "../ui/Dialog";
import { directory, labelName, readMerges, SpeakerContext, useSpeakers } from "./directory";
import type { Action, Segment } from "./directory";
import { SpeakerAvatar } from "./SpeakerAvatar";

const titles = {
  rename: "Name speaker", merge: "Merge speakers", dismiss: "Dismiss suggestion",
  assign: "Change speaker", restore: "Restore original speaker",
};
const verbs = {
  rename: "Save name", merge: "Merge speakers", dismiss: "Dismiss suggestion",
  assign: "Change speaker", restore: "Restore speaker",
};
const success = {
  rename: "Speaker name saved", merge: "Speakers merged. Source labels are retained.",
  dismiss: "Suggestion dismissed", assign: "Speaker changed", restore: "Original speaker restored",
};

export default function SpeakerWorkspace({ id, segments, children }: {
  id: string; segments?: Segment[]; children: ReactNode;
}) {
  const [action, manage] = useState<Action | null>(null);
  const [notice, setNotice] = useState("");
  const [merges, setMerges] = useState(() => readMerges(id));
  const value = useMemo(() => ({ ...directory(segments ?? [], merges), manage }), [segments, merges]);
  function rememberMerge(from: string, to: string) {
    const updated = new Map(merges).set(from, to);
    setMerges(updated);
    try { sessionStorage.setItem("vox:merges:" + id, JSON.stringify([...updated])); }
    catch { /* The in-memory mapping remains usable. */ }
  }
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3200);
    return () => clearTimeout(timer);
  }, [notice]);
  return <SpeakerContext.Provider value={value}>
    {children}
    {action && <IdentityDialog rememberMerge={rememberMerge} id={id} action={action} segments={segments ?? []}
      close={() => manage(null)} done={() => { manage(null); setNotice(success[action.kind]); }} />}
    {notice && <div className="vox-person-notice" role="status">{notice}</div>}
  </SpeakerContext.Provider>;
}

function IdentityDialog({ id, action, segments, close, done, rememberMerge }: {
  rememberMerge: (from: string, to: string) => void;
  id: string; action: Action; segments: Segment[]; close: () => void; done: () => void;
}) {
  const cache = useQueryClient();
  const { people, identities, originals } = useSpeakers();
  const { kind, label } = action;
  const source = identities.get(label);
  const segment = "segmentId" in action ? segments.find(s => s.id === action.segmentId) : undefined;
  const [name, setName] = useState(() => action.kind === "rename" ?
    action.suggestion ?? (source?.confirmed ? source.name : "") : "");
  const [target, setTarget] = useState("");
  const choices = (kind === "merge" ? people.map(p => p.label) : Array.from(originals))
    .filter(key => key && key !== label);
  const display = (key: string) => identities.get(key)?.name ?? labelName(key);
  const destination = kind === "restore" ? segment?.original_speaker ?? "" : target;
  const trimmed = name.trim();
  const invalid = !source || ("segmentId" in action &&
    (!segment || identities.get(segment.label ?? segment.speaker ?? "")?.label !== label));
  const duplicate = people.some(p => p.label !== label && p.name.toLowerCase() === trimmed.toLowerCase());
  const valid = !invalid && (kind === "rename" ? !!trimmed && Array.from(trimmed).length <= 100 &&
    (!source?.confirmed || source.name !== trimmed) :
    kind === "assign" || kind === "merge" ? choices.includes(target) : true);

  const save = useMutation({
    mutationFn: async () => {
      if (action.kind === "rename") {
        const result = await confirmSpeaker(id, label, trimmed);
        const updated = result.segments.find(item => item.label === label);
        if (updated && updated.speaker !== trimmed) {
          await Promise.all([["transcript", id], ["speakers", id], ["tasks", id], ["insights", id]]
            .map(queryKey => cache.invalidateQueries({ queryKey })));
          throw new Error("This label still displays a different name. If it was merged, rename the target speaker.");
        }
        return result;
      }
      if (action.kind === "merge") return mergeSpeakers(id, label, target);
      if (action.kind === "dismiss") return dismissSpeakerSuggestion(id, label);
      if ("segmentId" in action) return assignSpeaker(id, action.segmentId, kind === "restore" ? null : target);
      throw new Error("Unsupported speaker action.");
    },
    onSuccess: async result => {
      const key = Array.isArray(result) ? ["speakers", id] : ["transcript", id];
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData(key, result);
      if (kind === "merge") rememberMerge(label, target);
      if (kind !== "dismiss") {
        const keys = [["speakers", id], ["meeting", id], ["meetings"], ["insights", id],
          ["tasks", id], ["task-stats"], ["task-suggestions", id]];
        if (kind === "merge") keys.push(["transcript", id]);
        await Promise.all(keys.map(queryKey => cache.invalidateQueries({ queryKey })));
      }
      done();
    },
  });
  const busy = save.isPending;
  const delay = getErrorRetryAfterSeconds(save.error);
  const title = action.kind === "rename" && action.suggestion ? "Review suggested name" :
    kind === "rename" && source?.confirmed ? "Rename speaker" : titles[kind];
  return <Dialog open title={title} hideClose={busy} onClose={() => { if (!busy) close(); }}>
    <form className="vox-person-form" onSubmit={event => {
      event.preventDefault();
      if (valid && !busy) save.mutate();
    }}>
      <div className="vox-person-line">
        <SpeakerAvatar size="large" name={display(label)} />
        <strong>{display(label)}</strong>
        {(destination || kind === "restore" || trimmed) && <>
          <ArrowRight size={16} aria-hidden />
          <SpeakerAvatar size="large" name={trimmed || display(destination)} />
          <strong>{trimmed || display(destination)}</strong>
        </>}
      </div>
      {segment && <blockquote>{segment.text}</blockquote>}
      {kind === "rename" && <>
        <label className="vox-form-field">Display name
          <TextInput autoFocus required value={name} disabled={busy} placeholder="Enter a name"
            onChange={e => setName(e.target.value)} />
        </label>
        {Array.from(trimmed).length > 100 && <p role="alert">Use at most 100 characters.</p>}
        {duplicate && <p>Another label uses this name. Saving keeps the two labels separate.</p>}
        <p>Updates all segments and linked task assignees for label {label}. Saved AI notes may need updating.</p>
      </>}
      {(kind === "merge" || kind === "assign") && <>
        <label className="vox-form-field">{kind === "merge" ? "Merge into" : "Assign this segment to"}
          <select className="vox-input" autoFocus required disabled={busy} value={target}
            onChange={e => setTarget(e.target.value)}>
            <option value="">Choose a speaker</option>
            {choices.map(key => <option value={key} key={key}>{display(key)} · {key}</option>)}
          </select>
        </label>
        {kind === "merge" ?
          <p>All segments for label {label} will use the selected identity. Linked tasks move to that label. The original labels remain in the transcript. This merge cannot be undone here.</p> :
          <p>Only this segment changes. Its text and task ownership stay the same.</p>}
      </>}
      {kind === "restore" && <p>Restore the original speaker label for this segment and keep its current text.</p>}
      {kind === "dismiss" && <p>Hide this identity suggestion for label {label} in this meeting. You can still name the speaker manually.</p>}
      {invalid && !busy && <p role="alert">The speaker changed. Close this dialog and select the speaker again.</p>}
      {save.error && <p className="vox-form-error" role="alert">{save.error.message}
        {delay ? " Retry in " + delay + " seconds." : ""}</p>}
      <div className="vox-dialog-actions">
        <Button disabled={busy} onClick={close}>Cancel</Button>
        <Button type="submit" variant={kind === "merge" ? "danger" : "primary"} disabled={busy || !valid}>
          {busy ? "Saving…" : verbs[kind]}
        </Button>
      </div>
    </form>
  </Dialog>;
}
