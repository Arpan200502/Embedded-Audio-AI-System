import { LoaderCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";

import type { UploadProgress as UploadProgressValue } from "../../api/audio";
import { useAppearance } from "../../hooks/appearance";
import { formatFileSize } from "../../utils/format";

type UploadProgressProps = {
  filename: string;
  phase: "uploading" | "server_validating";
  progress: UploadProgressValue | null;
  onRequestCancel: () => void;
};

export default function UploadProgress({
  filename,
  phase,
  progress,
  onRequestCancel,
}: UploadProgressProps) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  const validating = phase === "server_validating";
  const percent = !validating ? progress?.percent ?? null : null;

  let detail = "Upload in progress…";
  if (validating) {
    detail = "Upload complete. Verifying the recording with the server.";
  } else if (progress) {
    if (progress.percent !== null && progress.total !== null) {
      detail = `${formatFileSize(progress.loaded)} of ${formatFileSize(progress.total)}`;
    } else if (progress.loaded > 0) {
      detail = `${formatFileSize(progress.loaded)} uploaded`;
    }
  }

  return (
    <div className="vox-upload-progress" role="group" aria-label="Upload progress">
      <div className="vox-upload-progress-head">
        <span className="vox-upload-progress-icon" aria-hidden="true">
          <LoaderCircle size={20} className="vox-spin" />
        </span>
        <div className="vox-upload-progress-copy">
          <p className="vox-upload-progress-title">
            {validating ? "Checking audio…" : "Uploading your recording…"}
          </p>
          <p className="vox-upload-progress-file" title={filename}>
            {filename}
          </p>
        </div>
        {!validating && percent !== null && (
          <span className="vox-upload-progress-percent" aria-hidden="true">
            {percent}%
          </span>
        )}
      </div>

      <div
        className="vox-upload-progress-track"
        data-mode={validating || percent === null ? "indeterminate" : "determinate"}
        role="progressbar"
        aria-label={validating ? "Checking uploaded audio" : "Upload progress"}
        aria-valuemin={validating || percent === null ? undefined : 0}
        aria-valuemax={validating || percent === null ? undefined : 100}
        aria-valuenow={validating || percent === null ? undefined : percent}
        aria-valuetext={
          validating
            ? "Upload complete. Checking audio with the server."
            : percent !== null
              ? `${percent}% uploaded`
              : "Upload in progress"
        }
      >
        {!validating && percent !== null ? (
          <motion.div
            className="vox-upload-progress-fill"
            initial={false}
            animate={{ width: `${percent}%` }}
            transition={
              reduceMotion
                ? { duration: 0 }
                : { duration: 0.25, ease: [0.22, 1, 0.36, 1] }
            }
          />
        ) : (
          <div className="vox-upload-progress-indeterminate" />
        )}
      </div>

      <div className="vox-upload-progress-meta">
        <span>{detail}</span>
        <button
          type="button"
          className="vox-upload-link-button"
          onClick={onRequestCancel}
        >
          Cancel upload
        </button>
      </div>
    </div>
  );
}
