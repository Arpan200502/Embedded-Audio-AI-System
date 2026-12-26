import {
  AlertCircle,
  CheckCircle2,
  Circle,
  LoaderCircle,
  Radio,
  TriangleAlert,
} from "lucide-react";

const labels: Record<string, string> = {
  uploaded: "Uploaded",
  recording: "Recording",
  recorded: "Recorded",
  interrupted: "Interrupted",
  submitting: "Submitting",
  submission_unknown: "Submission unconfirmed",
  transcribing: "Transcribing",
  queued: "Queued",
  processing: "Processing",
  transcribed: "Transcribed",
  failed: "Failed",
};

export default function MeetingStatus({ status }: { status: string }) {
  const label = labels[status] ?? status.replaceAll("_", " ");
  const className = `vox-meeting-status vox-meeting-status-${status}`;

  if (status === "recording") {
    return (
      <span className={className}>
        <Radio size={13} aria-hidden="true" />
        {label}
      </span>
    );
  }
  if (status === "submitting" || status === "transcribing" || status === "queued" || status === "processing") {
    return (
      <span className={className}>
        <LoaderCircle size={13} className="vox-spin" aria-hidden="true" />
        {label}
      </span>
    );
  }
  if (status === "interrupted" || status === "submission_unknown") {
    return (
      <span className={className}>
        <TriangleAlert size={13} aria-hidden="true" />
        {label}
      </span>
    );
  }
  if (status === "transcribed") {
    return (
      <span className={className}>
        <CheckCircle2 size={13} aria-hidden="true" />
        {label}
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className={className}>
        <AlertCircle size={13} aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span className={className}>
      <Circle size={10} aria-hidden="true" />
      {label}
    </span>
  );
}
