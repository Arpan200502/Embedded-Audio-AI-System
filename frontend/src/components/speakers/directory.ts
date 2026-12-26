import { createContext, useContext } from "react";
import type { Transcript } from "../../api/transcripts";

export type Segment = Transcript["segments"][number];
export type Identity = {
  label: string;
  name: string;
  confirmed: boolean;
  references: number[];
  labels: string[];
};
export type Action =
  | { kind: "rename"; label: string; suggestion?: string }
  | { kind: "merge" | "dismiss"; label: string }
  | { kind: "assign" | "restore"; label: string; segmentId: string };

export function labelName(label: string) {
  return !label ? "Unknown speaker" : /^[A-Z]$/.test(label) ? "Speaker " + label : label;
}

export function readMerges(id: string): Map<string, string> {
  try {
    const entries: unknown = JSON.parse(sessionStorage.getItem("vox:merges:" + id) ?? "[]");
    if (Array.isArray(entries)) {
      const result = new Map<string, string>();
      for (const pair of entries) {
        if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1] === "string")
          result.set(pair[0], pair[1]);
      }
      return result;
    }
  } catch { /* Session storage may be unavailable. */ }
  return new Map();
}

export function directory(segments: Segment[], merges = new Map<string, string>()) {
  const identities = new Map<string, Identity>();
  const originals = new Set<string>();
  segments.forEach((segment, index) => {
    const label = segment.label ?? segment.speaker ?? "";
    if (segment.original_speaker) originals.add(segment.original_speaker);
    if (label) originals.add(label);
    let person = identities.get(label);
    if (!person) {
      const name = segment.speaker || label;
      person = { label, name: segment.confirmed ? name : labelName(name),
        confirmed: !!segment.confirmed, references: [], labels: [label] };
      identities.set(label, person);
    }
    // Evidence references always address the full, unfiltered transcript.
    person.references.push(index + 1);
  });
  // The API preserves source labels but does not expose an alias map.
  // Only fold confirmed pairs while the server still reports matching identities.
  for (const [from, to] of merges) {
    const source = identities.get(from);
    const target = identities.get(to);
    if (!source || !target || source === target || source.name !== target.name ||
        source.confirmed !== target.confirmed || merges.has(to)) continue;
    target.labels.push(from);
    target.references = target.references.concat(source.references).sort((a, b) => a - b);
    identities.set(from, target);
    originals.delete(from);
  }
  const people = Array.from(new Set(identities.values()));
  return { people, identities, originals };
}

export const SpeakerContext = createContext<ReturnType<typeof directory> & {
  manage: (action: Action) => void;
}>({ ...directory([]), manage: () => undefined });

export function useSpeakers() {
  return useContext(SpeakerContext);
}
