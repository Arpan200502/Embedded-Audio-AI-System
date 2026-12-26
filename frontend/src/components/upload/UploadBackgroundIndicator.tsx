import { AlertCircle, LoaderCircle } from "lucide-react";

import { useAudioUpload } from "../../hooks/useAudioUpload";
import type { UploadPhase } from "../../hooks/useAudioUpload";

const visiblePhases: UploadPhase[] = [
  "uploaded",
  "submitting_transcription",
  "queued",
  "transcribing",
  "failed",
  "submission_unknown",
];

export default function UploadBackgroundIndicator() {
  const { state, openBackgroundDialog } = useAudioUpload();
  const { phase, background, meetingId, meetingTitle } = state;

  if (!background || !meetingId || !visiblePhases.includes(phase)) {
    return null;
  }

  const needsAttention = phase === "failed" || phase === "submission_unknown";
  const label =
    phase === "failed"
      ? "Transcription needs attention"
      : phase === "submission_unknown"
        ? "Transcription status unconfirmed"
        : meetingTitle
          ? `Processing ${meetingTitle}`
          : "Processing your recording…";

  return (
    <div className="vox-upload-background-pill">
      <span
        className="vox-upload-background-icon"
        data-attention={needsAttention}
        aria-hidden="true"
      >
        {needsAttention ? (
          <AlertCircle size={16} />
        ) : (
          <LoaderCircle size={16} className="vox-spin" />
        )}
      </span>
      <span className="vox-upload-background-label" role="status" title={label}>
        {label}
      </span>
      <button
        type="button"
        className="vox-upload-pill-button"
        onClick={openBackgroundDialog}
      >
        {needsAttention ? "Review" : "View status"}
      </button>
    </div>
  );
}
