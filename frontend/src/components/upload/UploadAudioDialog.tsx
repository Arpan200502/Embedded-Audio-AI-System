import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Info,
  LoaderCircle,
  Sparkles,
  TriangleAlert,
  Upload,
} from "lucide-react";

import { analyzeMeeting } from "../../api/intelligence";
import { useAppearance } from "../../hooks/appearance";
import { useAudioUpload } from "../../hooks/useAudioUpload";
import type { UploadPhase } from "../../hooks/useAudioUpload";
import { useCountdown } from "../../hooks/useCountdown";
import { Dialog } from "../ui/Dialog";
import { Button } from "../ui/UI";
import AudioDropzone from "./AudioDropzone";
import AudioFilePreview from "./AudioFilePreview";
import ProcessingTimeline from "./ProcessingTimeline";
import UploadError from "./UploadError";
import UploadProgress from "./UploadProgress";

function getDialogTitle(phase: UploadPhase, errorStage?: string): string {
  if (phase === "completed") return "Transcript ready";
  if (phase === "submission_unknown") return "Transcription status";
  if (phase === "failed") {
    return errorStage === "transcription"
      ? "Transcription issue"
      : "Upload issue";
  }
  return "Upload audio";
}

export default function UploadAudioDialog() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const [confirmCancel, setConfirmCancel] = useState(false);

  const {
    state,
    dialogOpen,
    supportedFormats,
    maxUploadSizeMb,
    maxDurationMinutes,
    configLoading,
    configError,
    aiConfigured,
    checkingStatus,
    selectFiles,
    removeFile,
    chooseAnotherFile,
    startUpload,
    cancelUpload,
    retryTranscription,
    checkStatus,
    closeDialog,
    continueInBackground,
    resetUpload,
  } = useAudioUpload();

  const uploadCooldown = useCountdown(
    state.rateLimitScope === "upload" ? state.rateLimitUntil : null,
  );

  useEffect(() => {
    if (
      confirmCancel &&
      state.phase !== "uploading" &&
      state.phase !== "server_validating"
    ) {
      setConfirmCancel(false);
    }
  }, [confirmCancel, state.phase]);

  const analyze = useMutation({
    mutationFn: (meetingId: string) => analyzeMeeting(meetingId, false),
    onSuccess: async (_insights, meetingId) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["meeting", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["insights", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["analysis-status", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["tasks", meetingId] }),
        queryClient.invalidateQueries({ queryKey: ["meetings"] }),
      ]);
      closeDialog();
      navigate(`/meetings/${meetingId}`);
    },
  });

  const analyzingThisMeeting =
    analyze.isPending && analyze.variables === state.meetingId;
  const analyzeError =
    analyze.error && analyze.variables === state.meetingId
      ? analyze.error instanceof Error
        ? analyze.error.message
        : "Could not generate AI notes. You can still open the meeting."
      : null;

  const isSelectPhase =
    state.phase === "idle" ||
    state.phase === "ready" ||
    state.phase === "cancelled";
  const isProgressPhase =
    state.phase === "uploading" || state.phase === "server_validating";
  const isProcessingPhase =
    state.phase === "uploaded" ||
    state.phase === "submitting_transcription" ||
    state.phase === "queued" ||
    state.phase === "transcribing";

  let contentKey: string;
  if (isSelectPhase) {
    contentKey = "select";
  } else if (isProgressPhase) {
    contentKey = "progress";
  } else if (isProcessingPhase) {
    contentKey = "processing";
  } else if (state.phase === "completed") {
    contentKey = "completed";
  } else if (state.phase === "submission_unknown") {
    contentKey = "submission-unknown";
  } else {
    contentKey = `failed-${state.error?.stage ?? "unknown"}`;
  }

  function handleOpenMeeting() {
    if (!state.meetingId) {
      return;
    }
    const meetingId = state.meetingId;
    closeDialog();
    navigate(`/meetings/${meetingId}`);
  }

  function handleBackToMeetings() {
    closeDialog();
    navigate("/");
  }

  function handleUploadAnother() {
    resetUpload();
    setConfirmCancel(false);
  }

  const dialogTitle = getDialogTitle(state.phase, state.error?.stage);

  return (
    <>
      <Dialog
        open={dialogOpen}
        title={dialogTitle}
        onClose={closeDialog}
        hideClose={isProgressPhase}
        className="vox-upload-dialog"
      >
        <div className="vox-upload-dialog-body">
          <AnimatePresence initial={false} mode="wait">
            <motion.div
              key={contentKey}
              className="vox-upload-stage"
              initial={
                reduceMotion ? false : { opacity: 0, y: 8 }
              }
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
              transition={
                reduceMotion
                  ? { duration: 0 }
                  : { duration: 0.22, ease: [0.22, 1, 0.36, 1] }
              }
            >
              {isSelectPhase && (
                <>
                  <div className="vox-upload-intro">
                    <h3>Add a recording</h3>
                    <p>
                      Upload an audio file and we’ll turn it into a searchable
                      transcript.
                    </p>
                  </div>

                  {state.phase === "cancelled" && (
                    <div className="vox-upload-info" role="status">
                      <Info size={16} aria-hidden="true" />
                      <span>
                        Upload cancelled. Choose another file to try again.
                      </span>
                    </div>
                  )}

                  {uploadCooldown > 0 && (
                    <p className="vox-upload-warning" role="status">
                      <TriangleAlert size={15} aria-hidden="true" />
                      <span>
                        Too many requests. Please try again shortly. Uploads are
                        paused for {uploadCooldown} second
                        {uploadCooldown === 1 ? "" : "s"}.
                      </span>
                    </p>
                  )}

                  {state.file ? (
                    <>
                      <AudioFilePreview
                        file={state.file}
                        onRemove={removeFile}
                      />
                      <div className="vox-upload-ready-actions">
                        <Button
                          variant="primary"
                          disabled={uploadCooldown > 0}
                          onClick={() => {
                            void startUpload();
                          }}
                        >
                          <Upload size={16} aria-hidden="true" />
                          {uploadCooldown > 0
                            ? `Try again in ${uploadCooldown}s`
                            : "Upload and transcribe"}
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={chooseAnotherFile}
                        >
                          Choose a different file
                        </Button>
                      </div>
                      <p className="vox-upload-ready-note">
                        The recording will be checked on the server before
                        transcription begins.
                      </p>
                    </>
                  ) : (
                    <>
                      <AudioDropzone
                        onSelect={selectFiles}
                        formats={supportedFormats}
                        maxUploadSizeMb={maxUploadSizeMb}
                        maxDurationMinutes={maxDurationMinutes}
                        configLoading={configLoading}
                      />
                      {state.fileIssue && (
                        <p className="vox-upload-file-issue" role="alert">
                          <AlertCircle size={15} aria-hidden="true" />
                          <span>{state.fileIssue}</span>
                        </p>
                      )}
                      {configError && (
                        <p className="vox-upload-config-note">
                          Upload limits could not be loaded. Using the default
                          supported formats; the server will still check your
                          file.
                        </p>
                      )}
                    </>
                  )}
                </>
              )}

              {isProgressPhase && (
                <UploadProgress
                  filename={state.file?.name ?? "Your audio file"}
                  phase={state.phase as "uploading" | "server_validating"}
                  progress={state.progress}
                  onRequestCancel={() => setConfirmCancel(true)}
                />
              )}

              {isProcessingPhase && (
                <>
                  <ProcessingTimeline
                    phase={state.phase}
                    meetingTitle={state.meetingTitle}
                    warning={state.warning}
                  />
                  <div className="vox-upload-processing-footer">
                    <Button
                      variant="secondary"
                      onClick={continueInBackground}
                    >
                      Continue in background
                    </Button>
                  </div>
                </>
              )}

              {state.phase === "completed" && (
                <div className="vox-upload-success">
                  <span className="vox-upload-success-icon" aria-hidden="true">
                    <CheckCircle2 size={30} strokeWidth={1.7} />
                  </span>
                  <h3>Your transcript is ready</h3>
                  <p
                    className="vox-upload-success-title"
                    title={state.meetingTitle ?? undefined}
                  >
                    {state.meetingTitle ?? "Your recording"}
                  </p>
                  <p className="vox-upload-success-copy">
                    Review the transcript, speaker labels, and insights in your
                    meeting workspace.
                  </p>

                  {analyzeError && (
                    <p className="vox-upload-analyze-error" role="alert">
                      {analyzeError}
                    </p>
                  )}

                  <div className="vox-upload-success-actions">
                    <Button
                      variant="primary"
                      disabled={analyzingThisMeeting}
                      onClick={handleOpenMeeting}
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                      Open meeting
                    </Button>
                    {aiConfigured !== false && state.meetingId && (
                      <Button
                        variant="secondary"
                        disabled={analyzingThisMeeting}
                        onClick={() => {
                          if (state.meetingId) {
                            analyze.mutate(state.meetingId);
                          }
                        }}
                      >
                        {analyzingThisMeeting ? (
                          <LoaderCircle
                            size={15}
                            className="vox-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Sparkles size={15} aria-hidden="true" />
                        )}
                        {analyzingThisMeeting
                          ? "Generating AI notes…"
                          : "Generate AI notes"}
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      disabled={analyzingThisMeeting}
                      onClick={handleUploadAnother}
                    >
                      Upload another
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={analyzingThisMeeting}
                      onClick={handleBackToMeetings}
                    >
                      Return to meetings
                    </Button>
                  </div>
                </div>
              )}

              {(state.phase === "failed" ||
                state.phase === "submission_unknown") &&
                state.error && (
                  <UploadError
                    failure={state.error}
                    phase={state.phase}
                    file={state.file}
                    rateLimitUntil={state.rateLimitUntil}
                    rateLimitScope={state.rateLimitScope}
                    warning={state.warning}
                    checkingStatus={checkingStatus}
                    onRetryUpload={() => {
                      void startUpload();
                    }}
                    onRetryTranscription={() => {
                      void retryTranscription();
                    }}
                    onCheckStatus={() => {
                      void checkStatus();
                    }}
                    onChooseAnother={chooseAnotherFile}
                    onOpenMeeting={
                      state.meetingId ? handleOpenMeeting : undefined
                    }
                  />
                )}
            </motion.div>
          </AnimatePresence>
        </div>
      </Dialog>

      <Dialog
        open={confirmCancel && dialogOpen}
        title="Cancel upload?"
        onClose={() => setConfirmCancel(false)}
        role="alertdialog"
        className="vox-upload-confirm-dialog"
      >
        <div className="vox-upload-confirm">
          <p>
            This upload is still in progress. If you cancel now, the recording
            may not be saved.
          </p>
          <div className="vox-dialog-actions">
            <Button
              variant="secondary"
              onClick={() => setConfirmCancel(false)}
            >
              Keep uploading
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmCancel(false);
                cancelUpload();
              }}
            >
              Cancel upload
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
