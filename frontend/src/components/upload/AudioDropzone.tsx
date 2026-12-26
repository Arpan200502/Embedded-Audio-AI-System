import { useRef, useState } from "react";
import { UploadCloud } from "lucide-react";

import {
  formatSupportedFormats,
  getAudioAcceptAttribute,
} from "../../utils/audioValidation";

type AudioDropzoneProps = {
  onSelect: (files: File[]) => void;
  formats: string[];
  maxUploadSizeMb: number | null;
  maxDurationMinutes: number | null;
  disabled?: boolean;
  configLoading?: boolean;
};

export default function AudioDropzone({
  onSelect,
  formats,
  maxUploadSizeMb,
  maxDurationMinutes,
  disabled = false,
  configLoading = false,
}: AudioDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);
  const [dragging, setDragging] = useState(false);
  const constraintsId = "vox-upload-constraints";

  const limitParts: string[] = [];
  if (maxUploadSizeMb !== null) {
    limitParts.push(`up to ${maxUploadSizeMb} MB`);
  }
  if (maxDurationMinutes !== null) {
    limitParts.push(`up to ${maxDurationMinutes} minutes`);
  }

  function openPicker() {
    if (!disabled) {
      inputRef.current?.click();
    }
  }

  return (
    <div className="vox-upload-dropzone-wrap">
      <input
        ref={inputRef}
        hidden
        type="file"
        accept={getAudioAcceptAttribute(formats)}
        aria-label="Choose audio file"
        disabled={disabled}
        onChange={(event) => {
          const files = event.target.files ? Array.from(event.target.files) : [];
          event.target.value = "";
          if (files.length > 0) {
            onSelect(files);
          }
        }}
      />

      <button
        type="button"
        className="vox-upload-dropzone"
        data-dragging={dragging}
        disabled={disabled}
        aria-describedby={constraintsId}
        onClick={openPicker}
        onDragEnter={(event) => {
          event.preventDefault();
          if (disabled) return;
          dragDepth.current += 1;
          setDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = disabled ? "none" : "copy";
        }}
        onDragLeave={(event) => {
          event.preventDefault();
          dragDepth.current = Math.max(0, dragDepth.current - 1);
          if (dragDepth.current === 0) {
            setDragging(false);
          }
        }}
        onDrop={(event) => {
          event.preventDefault();
          dragDepth.current = 0;
          setDragging(false);
          if (disabled) return;
          const files = event.dataTransfer.files
            ? Array.from(event.dataTransfer.files)
            : [];
          if (files.length > 0) {
            onSelect(files);
          }
        }}
      >
        <span className="vox-upload-dropzone-icon" aria-hidden="true">
          <UploadCloud size={24} strokeWidth={1.65} />
        </span>
        <span className="vox-upload-dropzone-copy">
          <span className="vox-upload-dropzone-title">
            {dragging ? "Drop your audio file here" : "Drop an audio file here"}
          </span>
          <span className="vox-upload-dropzone-subtitle">
            or choose a file from your device
          </span>
        </span>
        <span className="vox-upload-dropzone-hint" id={constraintsId}>
          <span>
            {configLoading
              ? "Loading supported formats…"
              : `${formatSupportedFormats(formats)} files`}
          </span>
          {limitParts.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span>{limitParts.join(" · ")}</span>
            </>
          )}
        </span>
      </button>
    </div>
  );
}
