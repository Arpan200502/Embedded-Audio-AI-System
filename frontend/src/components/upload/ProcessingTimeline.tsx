import {
  Check,
  Circle,
  LoaderCircle,
  TriangleAlert,
} from "lucide-react";

import type { UploadPhase } from "../../hooks/useAudioUpload";

type ProcessingTimelineProps = {
  phase: UploadPhase;
  meetingTitle: string | null;
  warning?: string | null;
};

type StepState = "done" | "active" | "pending";

const activePhases: UploadPhase[] = [
  "uploaded",
  "submitting_transcription",
  "queued",
  "transcribing",
];

function getHeadline(phase: UploadPhase): string {
  switch (phase) {
    case "uploaded":
      return "Upload received";
    case "submitting_transcription":
      return "Starting transcription…";
    case "queued":
      return "Queued for transcription…";
    case "transcribing":
      return "Transcribing your recording…";
    case "completed":
      return "Your transcript is ready";
    default:
      return "Processing audio…";
  }
}

function getDescription(phase: UploadPhase): string {
  switch (phase) {
    case "uploaded":
      return "Preparing to submit your recording for transcription.";
    case "submitting_transcription":
      return "Securing a transcription job for your recording.";
    case "queued":
      return "We’ll check automatically and let you know when your transcript is ready.";
    case "transcribing":
      return "This can take a few minutes for longer recordings.";
    case "completed":
      return "Open your meeting to review the transcript and insights.";
    default:
      return "Your recording is being processed.";
  }
}

export default function ProcessingTimeline({
  phase,
  meetingTitle,
  warning = null,
}: ProcessingTimelineProps) {
  const active = activePhases.includes(phase);
  const accepted =
    phase === "queued" || phase === "transcribing" || phase === "completed";
  const transcriptionActive = phase === "queued" || phase === "transcribing";
  const complete = phase === "completed";

  const steps: { id: string; label: string; state: StepState }[] = [
    { id: "upload", label: "Audio uploaded", state: "done" },
    {
      id: "prepare",
      label: "Transcription accepted",
      state: accepted
        ? "done"
        : active
          ? "active"
          : "pending",
    },
    {
      id: "transcribe",
      label:
        phase === "queued"
          ? "Waiting for transcription"
          : phase === "transcribing"
            ? "Transcribing audio"
            : "Transcribe audio",
      state: transcriptionActive
        ? "active"
        : complete
          ? "done"
          : "pending",
    },
    {
      id: "ready",
      label: "Transcript ready",
      state: complete ? "active" : "pending",
    },
  ];

  return (
    <div className="vox-upload-processing" aria-live="polite">
      <div className="vox-upload-processing-head">
        <span
          className="vox-upload-processing-orb"
          data-complete={complete}
          aria-hidden="true"
        >
          {complete ? (
            <Check size={22} strokeWidth={2} />
          ) : (
            <LoaderCircle size={22} className="vox-spin" />
          )}
        </span>
        <div>
          <h3>{getHeadline(phase)}</h3>
          <p>{getDescription(phase)}</p>
          {meetingTitle && (
            <p className="vox-upload-processing-file" title={meetingTitle}>
              {meetingTitle}
            </p>
          )}
        </div>
      </div>

      <ol className="vox-upload-timeline" aria-label="Processing stages">
        {steps.map((step) => (
          <li
            key={step.id}
            className="vox-upload-timeline-step"
            data-state={step.state}
            aria-current={step.state === "active" ? "step" : undefined}
          >
            <span className="vox-upload-timeline-marker" aria-hidden="true">
              {step.state === "done" ? (
                <Check size={12} strokeWidth={2.4} />
              ) : step.state === "active" ? (
                <LoaderCircle size={12} className="vox-spin" />
              ) : (
                <Circle size={8} />
              )}
            </span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>

      {warning && (
        <p className="vox-upload-warning" role="status">
          <TriangleAlert size={15} aria-hidden="true" />
          <span>{warning}</span>
        </p>
      )}

      <p className="vox-upload-processing-note">
        You can close this window and keep working. Keep this tab open so we can
        update you when your transcript is ready.
      </p>
    </div>
  );
}
