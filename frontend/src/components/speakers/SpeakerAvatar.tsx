import { UserRound } from "lucide-react";
import "./speakers.css";

type Props = { name: string; size?: "tiny" | "small" | "large" };

export function SpeakerAvatar({ name, size = "small" }: Props) {
  const clean = name.trim().normalize("NFC");
  const unknown = !clean || /^(unknown speaker|unassigned|unknown)$/i.test(clean);
  const parts = clean.replace(/^Speaker (?=[A-Z0-9]+$)/, "").split(/\s+/);
  const first = (word: string) => Array.from(word)[0] ?? "";
  const initials = (first(parts[0]) + (parts.length > 1 ? first(parts[parts.length - 1]) : "")).toUpperCase();
  const hash = Array.from(clean.toLowerCase()).reduce((n, c) =>
    (Math.imul(n, 31) + (c.codePointAt(0) ?? 0)) >>> 0, 0);
  return <span aria-hidden="true" className={"vox-person-avatar is-" + size}
    data-tone={unknown ? "neutral" : hash % 6}>
    {unknown ? <UserRound size={size === "large" ? 20 : 13} /> : initials}
  </span>;
}

export function Owner({ name }: { name: string }) {
  return <span className="vox-person-owner"><SpeakerAvatar name={name} size="tiny" />{name}</span>;
}
