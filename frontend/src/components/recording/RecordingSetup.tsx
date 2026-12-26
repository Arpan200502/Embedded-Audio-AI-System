import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  ChevronLeft,
  History,
  LoaderCircle,
  Mic,
  Radio,
  Square,
} from "lucide-react";
import { Button } from "../ui/UI";
import RecordingNotice from "./RecordingNotice";
import { MicrophoneSelector } from "./MicrophoneSelector";
import { useAppearance } from "../../hooks/appearance";
import type { useMicrophones } from "../../hooks/useMicrophones";
import { checkMicrophoneSupport } from "../../utils/recording";
import type { MicrophoneError, RecordingError } from "./types";

type Props = {
  microphones: ReturnType<typeof useMicrophones>;
  resumeMode: boolean;
  resumePending: boolean;
  resumeTitle?: string | null;
  title: string;
  onTitleChange: (title: string) => void;
  error: RecordingError | null;
  maxDurationMinutes?: number;
  recovery?: ReactNode;
  onStart: () => void;
  onResume: () => void;
  onSelectMicrophone: (id: string) => void;
  onCancelResume: () => void;
  onBack: () => void;
  onOpenUpload: () => void;
};

function permissionCopy(state: ReturnType<typeof useMicrophones>["permission"]): {
  text: string;
  hint?: string;
} {
  switch (state) {
    case "granted":
      return { text: "Microphone access allowed" };
    case "denied":
      return {
        text: "Microphone access is blocked",
        hint: "Allow microphone access in your browser's site settings, then try again.",
      };
    case "prompt":
      return { text: "Your browser will ask for microphone permission" };
    case "checking":
      return { text: "Checking microphone permission…" };
    default:
      return { text: "Permission status is managed by your browser" };
  }
}

export default function RecordingSetup({
  microphones,
  resumeMode,
  resumePending,
  resumeTitle,
  title,
  onTitleChange,
  error,
  maxDurationMinutes,
  recovery,
  onStart,
  onResume,
  onSelectMicrophone,
  onCancelResume,
  onBack,
  onOpenUpload,
}: Props) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const { testing, meterRef } = microphones;

  const supportError = checkMicrophoneSupport();
  const permission = permissionCopy(microphones.permission);
  const busy = resumePending;
  const blocked = Boolean(supportError);
  const canUseDefault = Boolean(microphones.selectedId);

  function renderErrorActions(
    microphone?: MicrophoneError,
    onRetry?: () => void,
  ) {
    const retry = onRetry ?? (resumeMode ? onResume : onStart);
    const code = microphone?.code;
    const canDefault =
      canUseDefault &&
      (code === "overconstrained" ||
        code === "not_found" ||
        code === "not_readable" ||
        code === "unknown");

    return (
      <>
        <Button
          variant="secondary"
          size="small"
          onClick={retry}
          disabled={busy}
        >
          Try again
        </Button>
        {canDefault && (
          <Button
            variant="secondary"
            size="small"
            onClick={() => onSelectMicrophone("")}
            disabled={busy}
          >
            Use default
          </Button>
        )}
        <Button
          variant="secondary"
          size="small"
          onClick={onOpenUpload}
          disabled={busy}
        >
          Go to uploads
        </Button>
      </>
    );
  }

  return (
    <div className="vox-rec-setup-page">
      <motion.section
        className="vox-rec-setup-card"
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          reduceMotion
            ? { duration: 0 }
            : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
        }
      >
        <header className="vox-rec-setup-header">
          <p className="vox-rec-setup-eyebrow">
            <Radio size={13} strokeWidth={1.9} aria-hidden="true" />
            Live recording
          </p>
          <h1 className="vox-rec-setup-title">
            {resumeMode ? "Resume interrupted recording" : "Start a live recording"}
          </h1>
          <p className="vox-rec-setup-description">
            {resumeMode
              ? "The saved transcript will be restored before the microphone connects. Choose Resume when you are ready."
              : "Capture the room and follow the transcript as people speak."}
          </p>
        </header>

        {resumeMode && (
          <div className="vox-rec-resume-banner">
            <History size={17} strokeWidth={1.8} aria-hidden="true" />
            <div>
              <strong>Resuming a saved meeting</strong>
              <span>
                {resumeTitle
                  ? `${resumeTitle} — finalized transcript and elapsed time will be restored.`
                  : "Finalized transcript and elapsed time will be restored."}
              </span>
            </div>
          </div>
        )}

        {error && (
          <RecordingNotice
            tone="error"
            title={error.title}
            message={error.message}
            action={renderErrorActions(
              error.microphoneCode
                ? { code: error.microphoneCode, title: error.title, message: error.message }
                : undefined,
            )}
          />
        )}

        {supportError && (
          <RecordingNotice
            tone="error"
            title={supportError.title}
            message={supportError.message}
            action={
              <Button
                variant="secondary"
                size="small"
                onClick={onOpenUpload}
              >
                Go to uploads
              </Button>
            }
          />
        )}

        <div className="vox-rec-setup-fields">
          {!resumeMode && (
            <label className="vox-rec-field" htmlFor="vox-recording-title">
              <span className="vox-rec-field-label">
                Meeting title <em>Optional</em>
              </span>
              <input
                id="vox-recording-title"
                className="vox-rec-input"
                type="text"
                value={title}
                onChange={(event) => onTitleChange(event.target.value)}
                placeholder="e.g. Weekly product sync"
                maxLength={150}
                autoComplete="off"
                disabled={busy}
              />
              <span className="vox-rec-field-hint">
                Leave empty to generate a title after recording.
              </span>
            </label>
          )}

          <MicrophoneSelector
            options={microphones.options}
            selectedId={microphones.selectedId}
            onChange={onSelectMicrophone}
            disabled={busy}
            disabledReason="Loading the saved transcript…"
          />

          <div
            className="vox-rec-permission-row"
            data-state={microphones.permission}
            role="status"
            aria-live="polite"
          >
            <span className="vox-rec-permission-dot" aria-hidden="true" />
            <div>
              <span>{permission.text}</span>
              {permission.hint && (
                <p className="vox-rec-permission-hint">{permission.hint}</p>
              )}
            </div>
          </div>

          {microphones.savedUnavailable && (
            <RecordingNotice
              tone="warning"
              title="Saved microphone unavailable"
              message="Your previously selected microphone is no longer available. The system default will be used instead."
            />
          )}

          {microphones.testError && (
            <RecordingNotice
              tone="error"
              title={microphones.testError.title}
              message={microphones.testError.message}
              action={renderErrorActions(microphones.testError, () => {
                void microphones.startTest();
              })}
            />
          )}

          <div className="vox-rec-test-panel">
            <div className="vox-rec-test-head">
              <span className="vox-rec-test-label">Input check</span>
              <span className="vox-rec-test-status">
                {testing
                  ? "Listening for microphone input…"
                  : "Nothing is sent or saved while testing."}
              </span>
            </div>
            <div className="vox-rec-test-row">
              <div
                className="vox-rec-meter"
                role="img"
                aria-label="Microphone input level indicator"
              >
                <div
                  ref={meterRef}
                  className="vox-rec-meter-fill"
                />
              </div>
              <Button
                variant="secondary"
                size="medium"
                className="vox-rec-test-button"
                onClick={() => {
                  if (testing) {
                    microphones.stopTest();
                  } else {
                    void microphones.startTest();
                  }
                }}
                disabled={busy || blocked}
              >
                {testing ? (
                  <Square
                    size={12}
                    strokeWidth={2.2}
                    fill="currentColor"
                    aria-hidden="true"
                  />
                ) : (
                  <Mic size={15} strokeWidth={1.8} aria-hidden="true" />
                )}
                {testing ? "Stop test" : "Test microphone"}
              </Button>
            </div>
          </div>
        </div>

        <div className="vox-rec-setup-actions">
          {resumeMode ? (
            <Button
              variant="secondary"
              onClick={onCancelResume}
              disabled={busy}
            >
              Record something new
            </Button>
          ) : (
            <Button variant="secondary" onClick={onBack}>
              Cancel
            </Button>
          )}
          <Button
            variant="primary"
            onClick={resumeMode ? onResume : onStart}
            disabled={busy || blocked}
          >
            {busy ? (
              <LoaderCircle size={16} className="vox-spin" aria-hidden="true" />
            ) : (
              <Mic size={16} strokeWidth={1.8} aria-hidden="true" />
            )}
            {resumeMode
              ? busy
                ? "Loading saved transcript…"
                : "Resume recording"
              : "Start recording"}
          </Button>
        </div>

        {maxDurationMinutes ? (
          <p className="vox-rec-setup-limit">
            Recording limit: up to {maxDurationMinutes} minutes.
          </p>
        ) : null}

        {resumeMode ? (
          <button
            type="button"
            className="vox-rec-back-meetings"
            onClick={onBack}
            disabled={busy}
          >
            <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
            Back to meetings
          </button>
        ) : recovery ? (
          <details className="vox-rec-setup-recovery">
            <summary>Recover an interrupted recording</summary>
            <div className="vox-rec-setup-recovery-body">{recovery}</div>
          </details>
        ) : null}
      </motion.section>
    </div>
  );
}
