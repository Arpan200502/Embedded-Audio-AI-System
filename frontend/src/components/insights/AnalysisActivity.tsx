import { LoaderCircle } from "lucide-react";
import { ApiError } from "../../api/intelligence";
import type { AnalysisStatus } from "../../types/intelligence";

type Props = {
  pending: boolean;
  hasInsights: boolean;
  status: AnalysisStatus | undefined;
  error: Error | null;
  onRetry: () => void;
};

export default function AnalysisActivity({
  pending,
  hasInsights,
  status,
  error,
  onRetry,
}: Props) {
  const running = pending || status?.status === "running";
  const failure =
    error instanceof ApiError && error.status === 429
      ? [
          "Analysis is rate limited. Try again later.",
          error.retryAfter ? `Retry-After: ${error.retryAfter}.` : "",
        ].filter(Boolean).join(" ")
      : error?.message;

  return (
    <>
      {running && (
        <div className="vox-analysis-activity" role="status">
          <span className="vox-analysis-activity-title">
            <LoaderCircle size={15} className="vox-spin" aria-hidden="true" />
            {hasInsights ? "Updating insights…" : "Generating insights…"}
          </span>
          {status?.status === "running" && status.chunks_total > 0 && (
            <>
              <div
                className="vox-progress-track"
                role="progressbar"
                aria-label="Analysis progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={status.progress}
              >
                <span
                  className="vox-progress-fill"
                  style={{ width: `${status.progress}%` }}
                />
              </div>
              <span className="vox-analysis-progress-copy">
                {status.phase || "analysis"} · {status.chunks_done} of{" "}
                {status.chunks_total} chunks · {status.progress}%
              </span>
            </>
          )}
        </div>
      )}

      {status?.status === "failed" && !running && !error && (
        <p className="vox-inline-error" role="status">
          {hasInsights
            ? "The last update failed. Your previous insights are still available."
            : "The last analysis failed. Your transcript and recording are still available."}
        </p>
      )}

      {error && (
        <div className="vox-inline-error" role="alert">
          <span>
            {hasInsights
              ? "Couldn't update insights. Your previous analysis is preserved."
              : `Could not generate initial insights. ${failure}`}
          </span>
          <button type="button" className="vox-inline-retry" onClick={onRetry}>
            Retry
          </button>
        </div>
      )}
    </>
  );
}
