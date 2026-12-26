import { voxMotion } from "../config/motion";
import SpeakerWorkspace from "../components/speakers/SpeakerWorkspace";
import MeetingExport from "../components/export/MeetingExport";
import TranscriptPanel from "../components/transcript/TranscriptPanel";
import { memo, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";

import { Link, useParams } from "react-router-dom";

import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import {
  ChevronLeft,
  LoaderCircle,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";

import {
  request,
  startTranscript,
} from "../api/transcripts";
import { retryTranscription as retryTranscriptionRequest } from "../api/audio";
import { retryAudioConsolidation } from "../api/meetings";

import type { Transcript } from "../api/transcripts";
import type { Meeting } from "../types/meeting";
import InsightsPanel from "../components/insights/InsightsPanel";
import { useAudioPlayer } from "../components/audio/audioPlayerContext";
import { useAppearance } from "../hooks/appearance";
import { useAudioUpload } from "../hooks/useAudioUpload";

import {
  formatDuration,
  formatDate,
} from "../utils/format";
import {
  computeProcessingPollDelay,
  isProcessingStatus,
} from "../utils/processing";
import {
  describeTranscriptPollError,
  describeTranscriptionError,
} from "../utils/uploadErrors";
import type { UploadErrorConfig } from "../utils/uploadErrors";

const EMPTY_UPLOAD_CONFIG: UploadErrorConfig = {
  supportedFormats: [],
  maxUploadSizeMb: null,
  maxDurationMinutes: null,
};

export default function MeetingPage() {
  const { id = "" } = useParams();

  const { seek, refreshAudio, error } = useAudioPlayer();
  return <Workspace key={id} id={id} seek={seek} refreshAudio={refreshAudio} audioError={error} />;
}

const Workspace = memo(function Workspace({ id, seek, refreshAudio, audioError }: {
  id: string;
  seek: (ms: number, play?: boolean) => void;
  refreshAudio: () => void;
  audioError: boolean;
}) {
  const queryClient = useQueryClient();
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const { trackedMeetingId, trackingProcessing } = useAudioUpload();
  const providerTrackingThisMeeting =
    trackedMeetingId === id && trackingProcessing;

  const [evidence, setEvidence] = useState<{ id: string } | null>(null);
  const [checkingMeeting, setCheckingMeeting] = useState(false);
  const pollStartRef = useRef<number | null>(null);

  // Retrieve meeting metadata independently of transcription.
  const meeting = useQuery({
    queryKey: ["meeting", id],
    queryFn: () => request<Meeting>(id),
    staleTime: 0,
    refetchInterval: (query) => {
      const current = query.state.data;
      if (!current) {
        return false;
      }
      if (
        isProcessingStatus(current.status) ||
        current.status === "submission_unknown"
      ) {
        return 4000;
      }
      return false;
    },
  });

  const status = meeting.data?.status;
  const activeProcessing = Boolean(status && isProcessingStatus(status));

  const submit = useMutation({
    mutationFn: startTranscript,
    onSuccess: async (updatedTranscript) => {
      queryClient.setQueryData(["transcript", id], updatedTranscript);
      await Promise.all([
        meeting.refetch(),
        queryClient.invalidateQueries({ queryKey: ["meetings"] }),
      ]);
    },
    onError: () => {
      void meeting.refetch();
    },
  });

  const retryTranscription = useMutation({
    mutationFn: () => retryTranscriptionRequest(id),
    onSuccess: async (updatedTranscript) => {
      queryClient.setQueryData(["transcript", id], updatedTranscript);
      await Promise.all([
        meeting.refetch(),
        queryClient.invalidateQueries({ queryKey: ["meetings"] }),
      ]);
    },
    onError: () => {
      void meeting.refetch();
    },
  });

  const retryAudio = useMutation({
    mutationFn: () => retryAudioConsolidation(id),
    onSuccess: async (updatedMeeting) => {
      queryClient.setQueryData(["meeting", id], updatedMeeting);
      await queryClient.invalidateQueries({ queryKey: ["meetings"] });
      refreshAudio();
    },
  });

  const audioNeedsRecovery = meeting.data?.source === "microphone"
    && ["recorded", "transcribed"].includes(status ?? "")
    && meeting.data.audio_available === false;

  // Poll only while the provider is processing audio. When the upload flow is
  // already tracking this meeting, it owns the polling cadence.
  const transcript = useQuery({
    queryKey: ["transcript", id],
    queryFn: () => request<Transcript>(`${id}/transcript`),
    enabled:
      !!status &&
      [
        "recorded",
        "submitting",
        "queued",
        "transcribing",
        "processing",
        "transcribed",
        "failed",
      ].includes(status),
    retry: false,
    refetchInterval: (query) => {
      if (providerTrackingThisMeeting) {
        return false;
      }

      const queryState = query.state;
      if (queryState.error) {
        const classification = describeTranscriptPollError(queryState.error);
        if (
          classification.kind === "submission_unknown" ||
          classification.kind === "failure"
        ) {
          return false;
        }
        if (classification.kind === "rate_limit") {
          return classification.retryAfterSeconds !== null
            ? Math.max(1000, classification.retryAfterSeconds * 1000)
            : 5000;
        }
        return 5000;
      }

      const transcriptStatus = queryState.data?.status ?? "";
      if (!["queued", "processing"].includes(transcriptStatus)) {
        return false;
      }
      if (pollStartRef.current === null) {
        pollStartRef.current = Date.now();
      }
      return computeProcessingPollDelay(Date.now() - pollStartRef.current);
    },
  });

  const data = transcript.data;
  const transcriptBusy =
    data?.status === "queued" || data?.status === "processing";
  const processing =
    transcriptBusy ||
    ((activeProcessing || status === "submitting") && !data?.status);
  const processingLabel =
    status === "queued" || data?.status === "queued"
      ? "Queued for transcription…"
      : status === "submitting"
        ? "Starting transcription…"
        : "Transcribing your recording…";

  useEffect(() => {
    if (!transcriptBusy && !activeProcessing) {
      pollStartRef.current = null;
    }
  }, [transcriptBusy, activeProcessing]);

  const transcriptErrorInfo = transcript.error
    ? describeTranscriptPollError(transcript.error)
    : null;
  const transcriptErrorIsTransient =
    transcriptErrorInfo?.kind === "warning" ||
    transcriptErrorInfo?.kind === "rate_limit";

  const submitFailure = submit.error
    ? describeTranscriptionError(submit.error, EMPTY_UPLOAD_CONFIG)
    : null;
  const retryFailure = retryTranscription.error
    ? describeTranscriptionError(retryTranscription.error, EMPTY_UPLOAD_CONFIG)
    : null;

  async function checkMeetingStatus() {
    if (checkingMeeting) {
      return;
    }
    setCheckingMeeting(true);
    try {
      await meeting.refetch();
      await queryClient.invalidateQueries({ queryKey: ["meetings"] });
    } finally {
      setCheckingMeeting(false);
    }
  }

  function jumpToEvidence(reference: number) {
    const segment = data?.segments[reference - 1];
    // Evidence is one-based in the complete API result, independent of filters.
    if (segment) setEvidence({ id: segment.id });
  }

  return (
    <motion.main
      className="vox-page vox-meeting-page"
      initial={reduceMotion ? false : { opacity: 0, scale: 0.99, y: 4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={reduceMotion ? { duration: 0 } : voxMotion.page}
    >
      <div className="vox-meeting-heading">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm text-muted hover:text-ink"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          All meetings
        </Link>

        {meeting.error && (
          <p role="alert">{meeting.error.message}</p>
        )}

        <header className="vox-meeting-header">
          <div className="vx-title-line">
            <h1 className="vox-page-title">
              {meeting.data?.title ?? "Meeting"}
            </h1>
            {meeting.data && data?.status === "completed" && (
              <MeetingExport meeting={meeting.data} transcript={data} />
            )}
          </div>

          {meeting.data && (
            <p className="mt-2 text-sm text-muted">
              {formatDate(meeting.data.created_at)}
              {" · "}
              {formatDuration(meeting.data.duration_seconds)}
            </p>
          )}
        </header>

        {audioNeedsRecovery && (
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <p role="status">
              Your recording segments are saved, but audio processing could not finish.
            </p>
            {retryAudio.error && (
              <p role="alert" className="mt-2 text-red-600">
                {retryAudio.error.message}
              </p>
            )}
            <button
              type="button"
              className="btn-secondary mt-3"
              disabled={retryAudio.isPending}
              onClick={() => retryAudio.mutate()}
            >
              {retryAudio.isPending
                ? "Processing audio…"
                : "Retry audio processing"}
            </button>
          </div>
        )}
      </div>

      <SpeakerWorkspace id={id} segments={data?.segments}>
      <div className="vox-meeting-grid">

        <TranscriptPanel id={id} evidence={evidence}
          data={data?.status === "completed" ? data : undefined}
          seek={seek} audioAvailable={!audioError && meeting.data?.audio_available !== false}
          reduce={!!reduceMotion}>
        {!meeting.isLoading && !processing && !transcript.isLoading && !transcript.error &&
          !["uploaded", "submission_unknown", "failed"].includes(status ?? "") &&
          data?.status !== "completed" && data?.status !== "failed" &&
          <p className="text-muted">Transcript unavailable.</p>}

        {/* Existing uploads awaiting transcription */}
        {status === "uploaded" && (
          <button
            className="btn-primary"
            disabled={submit.isPending}
            onClick={() => submit.mutate(id)}
          >
            {submit.isPending
              ? "Submitting…"
              : "Transcribe recording"}
          </button>
        )}

        {submitFailure && (
          <p role="alert" className="mt-3 text-red-600">
            {submitFailure.message}
          </p>
        )}

        {/* A transcription request whose outcome is uncertain must not be retried blindly. */}
        {status === "submission_unknown" && (
          <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
            <p role="alert" className="flex items-start gap-2">
              <TriangleAlert size={17} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                We could not confirm whether transcription started. Check the
                meeting status before trying again.
              </span>
            </p>
            <button
              type="button"
              className="btn-secondary mt-3 inline-flex items-center gap-2"
              disabled={checkingMeeting || meeting.isFetching}
              onClick={() => void checkMeetingStatus()}
            >
              {checkingMeeting || meeting.isFetching ? (
                <LoaderCircle size={14} className="vox-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}
              {checkingMeeting || meeting.isFetching
                ? "Checking status…"
                : "Check status"}
            </button>
          </div>
        )}

        {/* Provider processing state */}
        {processing && (!transcriptErrorInfo || transcriptErrorIsTransient) && (
          <div
            role="status"
            className="flex items-center gap-3 py-8 text-muted"
          >
            <LoaderCircle
              size={18}
              className="animate-spin"
              aria-hidden="true"
            />
            {processingLabel}
          </div>
        )}

        {(meeting.isLoading || transcript.isLoading) && !processing && !data && (
          <div role="status" aria-label="Loading transcript">
            {[1,2,3,4].map(n => <div key={n} className="tx-skeleton" />)}
          </div>
        )}

        {transcriptErrorInfo && transcriptErrorIsTransient && (
          <p
            role="status"
            className="mt-3 flex items-start gap-2 text-sm text-muted"
          >
            <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{transcriptErrorInfo.message}</span>
          </p>
        )}

        {transcript.error &&
          transcriptErrorInfo &&
          !transcriptErrorIsTransient &&
          !(transcriptErrorInfo.kind === "failure" && status === "failed") && (
            <div>
              <p role="alert" className="mb-3 text-red-600">
                {transcriptErrorInfo.message}
              </p>

              {transcriptErrorInfo.kind === "submission_unknown" ? (
                <button
                  className="btn-secondary inline-flex items-center gap-2"
                  disabled={checkingMeeting || meeting.isFetching}
                  onClick={() => void checkMeetingStatus()}
                >
                  {checkingMeeting || meeting.isFetching ? (
                    <LoaderCircle size={14} className="vox-spin" aria-hidden="true" />
                  ) : (
                    <RefreshCw size={14} aria-hidden="true" />
                  )}
                  {checkingMeeting || meeting.isFetching
                    ? "Checking status…"
                    : "Check status"}
                </button>
              ) : (
                <button
                  className="btn-secondary"
                  onClick={() => void transcript.refetch()}
                >
                  Retry
                </button>
              )}
            </div>
          )}

        {(data?.status === "failed" || status === "failed") && (
          <div>
            <p role="alert" className="text-red-600">
              Your recording was saved, but transcription could not finish.
            </p>
            {retryFailure && (
              <p role="alert" className="mt-2 text-sm text-red-600">
                {retryFailure.message}
              </p>
            )}
            <button
              type="button"
              className="btn-secondary mt-3 inline-flex items-center gap-2"
              disabled={retryTranscription.isPending}
              onClick={() => retryTranscription.mutate()}
            >
              {retryTranscription.isPending ? (
                <LoaderCircle size={14} className="vox-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={14} aria-hidden="true" />
              )}
              {retryTranscription.isPending
                ? "Retrying transcription…"
                : "Retry transcription"}
            </button>
          </div>
        )}

        </TranscriptPanel>

        {data?.status === "completed" && (
          <InsightsPanel
            id={id}
            meetingTitle={meeting.data?.title ?? "Meeting"}
            segments={data.segments}
            onJump={jumpToEvidence}
          />
        )}

      </div>
      </SpeakerWorkspace>
    </motion.main>
  );
});
