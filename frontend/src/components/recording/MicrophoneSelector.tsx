import { ChevronDown, Mic } from "lucide-react";
import type { MicrophoneOption } from "./types";

type SelectorProps = {
  options: MicrophoneOption[];
  selectedId: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  disabledReason?: string;
  id?: string;
};

export function MicrophoneSelector({
  options,
  selectedId,
  onChange,
  disabled = false,
  disabledReason,
  id = "vox-recording-microphone",
}: SelectorProps) {
  return (
    <label
      className="vox-rec-field vox-rec-mic-field"
      htmlFor={id}
      title={disabled ? disabledReason : undefined}
    >
      <span className="vox-rec-field-label">Microphone</span>
      <span className="vox-rec-select-wrap">
        <Mic size={16} strokeWidth={1.8} aria-hidden="true" />
        <select
          id={id}
          className="vox-rec-select"
          value={selectedId}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
        >
          {options.map((option) => (
            <option key={option.id || "default"} value={option.id}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="vox-rec-select-chevron"
          size={15}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </span>
    </label>
  );
}

type TriggerProps = {
  label: string;
  disabled?: boolean;
  disabledReason?: string;
};

export function IslandMicrophoneTrigger({
  label,
  disabled = true,
  disabledReason = "Stop the recording to switch microphones.",
}: TriggerProps) {
  return (
    <span
      className="vox-rec-island-mic-wrap"
      title={disabled ? disabledReason : "Microphone"}
    >
      <button
        type="button"
        className="vox-rec-island-mic"
        disabled={disabled}
        aria-label={
          disabled
            ? `Microphone: ${label}. ${disabledReason}`
            : `Microphone: ${label}`
        }
      >
        <Mic size={16} strokeWidth={1.8} aria-hidden="true" />
        <span className="vox-rec-island-mic-name">{label}</span>
        <ChevronDown
          className="vox-rec-island-chevron"
          size={14}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>
    </span>
  );
}
