import {
  AlertCircle,
  FileAudio,
  LoaderCircle,
  RefreshCw,
  FolderOpen,
} from "lucide-react";

import type { UploadFailure } from "../../utils/uploadErrors";
import type {
  UploadPhase,
  UploadRateLimitScope,
} from "../../hooks/useAudioUpload";
import { useCountdown } from "../../hooks/useCountdown";
import { formatFileSize } from "../../utils/format";
import { Button } from "../ui/UI";

type UploadErrorProps = {
  failure: UploadFailure;
  phase: UploadPhase;
  file: File | null;
  rateLimitUntil: number | null;
  rateLimitScope: UploadRateLimitScope | null;
  warning?: string | null;
  checkingStatus: boolean;
  onRetryUpload: () => void;
  onRetryTranscription: () => void;
  onCheckStatus: () => void;
  onChooseAnother: () => void;
  onOpenMeeting?: () => void;
};

export default function UploadError({
  failure,
  phase,
  file,
  rateLimitUntil,
  rateLimitScope,
  warning = null,
  checkingStatus,
  onRetryUpload,
  onRetryTranscription,
  onCheckStatus,
  onChooseAnother,
  onOpenMeeting,
}: UploadErrorProps) {
  const isUploadStage = failure.stage === "upload";
  const relevantScope: UploadRateLimitScope = isUploadStage
    ? "upload"
    : "transcription";
  const countdown = useCountdown(
    rateLimitScope === relevantScope ? rateLimitUntil : null,
  );
  const waiting = countdown > 0;
  const submissionUnknown =
    failure.kind === "submission_unknown" || phase === "submission_unknown";

  const title = submissionUnknown
    ? "Transcription status unconfirmed"
    : isUploadStage
      ? "Upload didn’t finish"
      : "Transcription didn’t finish";

  return (
    <div className="vox-upload-error-view">
      {isUploadStage && file && (
        <div className="vox-upload-failed-file">
          <FileAudio size={17} aria-hidden="true" />
          <span className="vox-upload-failed-file-name" title={file.name}>
            {file.name}
          </span>
          <span className="vox-upload-failed-file-size">
            {formatFileSize(file.size)}
          </span>
        </div>
      )}

      <div className="vox-upload-error" role="alert">
        <span className="vox-upload-error-icon" aria-hidden="true">
          <AlertCircle size={22} strokeWidth={1.8} />
        </span>
        <div className="vox-upload-error-copy">
          <h3>{title}</h3>
          <p>{failure.message}</p>
          {!isUploadStage && !submissionUnknown && (
            <p className="vox-upload-error-hint">
              Your recording is saved. Retry transcription without uploading it
              again.
            </p>
          )}
          {waiting && (
            <p className="vox-upload-error-countdown" role="status">
              You can try again in {countdown} second{countdown === 1 ? "" : "s"}.
            </p>
          )}
          {warning && (
            <p className="vox-upload-error-hint" role="status">
              {warning}
            </p>
          )}
        </div>
      </div>

      <div className="vox-upload-error-actions">
        {isUploadStage && failure.canRetryUpload && (
          <Button variant="primary" disabled={waiting} onClick={onRetryUpload}>
            <RefreshCw size={15} aria-hidden="true" />
            Try upload again
          </Button>
        )}

        {!isUploadStage && failure.canRetryTranscription && (
          <Button
            variant="primary"
            disabled={waiting || checkingStatus}
            onClick={onRetryTranscription}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Try transcription again
          </Button>
        )}

        {failure.canCheckStatus && (
          <Button
            variant={submissionUnknown ? "primary" : "secondary"}
            disabled={checkingStatus}
            onClick={onCheckStatus}
          >
            {checkingStatus ? (
              <LoaderCircle size={15} className="vox-spin" aria-hidden="true" />
            ) : (
              <RefreshCw size={15} aria-hidden="true" />
            )}
            {checkingStatus ? "Checking status…" : "Check status"}
          </Button>
        )}

        {failure.canChooseAnother && isUploadStage && (
          <Button variant="secondary" onClick={onChooseAnother}>
            Choose another file
          </Button>
        )}

        {onOpenMeeting && !isUploadStage && (
          <Button variant="secondary" onClick={onOpenMeeting}>
            <FolderOpen size={15} aria-hidden="true" />
            Open meeting
          </Button>
        )}
      </div>

      {submissionUnknown && (
        <p className="vox-upload-error-footnote">
          Do not upload the same recording again. Check the meeting status first.
        </p>
      )}
    </div>
  );
}
