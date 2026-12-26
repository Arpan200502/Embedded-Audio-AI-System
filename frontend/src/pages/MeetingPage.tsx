import { useRef, useState } from "react";

import { Link, useParams } from "react-router-dom";

import {
  useMutation,
  useQuery,
} from "@tanstack/react-query";

import {
  ChevronLeft,
  LoaderCircle,
  TextQuote,
} from "lucide-react";

import {
  request,
  startTranscript,
} from "../api/transcripts";

import type { Transcript } from "../api/transcripts";
import type { Meeting } from "../types/meeting";
import InsightsPanel from "../components/insights/InsightsPanel";

import {
  formatDuration,
  formatDate,
} from "../utils/format";

export default function MeetingPage() {
  const { id = "" } = useParams();

  const player = useRef<HTMLAudioElement>(null);

  const [error, setError] = useState("");
  const [highlighted, setHighlighted] =
    useState<string | null>(null);

  // Retrieve meeting metadata independently of transcription.
  const meeting = useQuery({
    queryKey: ["meeting", id],
    queryFn: () => request<Meeting>(id),
    staleTime: 0,
  });

  const submit = useMutation({
    mutationFn: startTranscript,

    onSuccess: async () => {
      await meeting.refetch();
    },
  });

  const status = meeting.data?.status;

  // Poll only while the provider is processing audio.
  const transcript = useQuery({
    queryKey: ["transcript", id],

    queryFn: () =>
      request<Transcript>(`${id}/transcript`),

    enabled:
      !!status &&
      [
        "recorded",
        "transcribing",
        "transcribed",
        "failed",
      ].includes(status),

    retry: false,

    refetchInterval: (query) => {
      const state = query.state;

      if (state.error) {
        return false;
      }

      return ["queued", "processing"].includes(
        state.data?.status ?? ""
      )
        ? 3000
        : false;
    },
  });

  // Convert transcript milliseconds into browser playback seconds.
  async function seek(milliseconds: number) {
    const audio = player.current;

    if (!audio) {
      return;
    }

    try {
      audio.currentTime = milliseconds / 1000;

      await audio.play();

      setError("");
    } catch {
      setError("Playback unavailable.");
    }
  }

  const data = transcript.data;

  function jumpToEvidence(index: number) {
    const segment = data?.segments[index];

    if (!segment || segment.has_timing === false) {
      return;
    }

    setHighlighted(segment.id);

    document
      .getElementById(`segment-${segment.id}`)
      ?.scrollIntoView({
        behavior: "smooth",
        block: "center",
      });

    void seek(segment.start);
  }

  return (
    <main className="vox-page vox-meeting-page">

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

      {/* Meeting identity */}
      <header className="vox-meeting-header">
        <h1 className="vox-page-title">
          {meeting.data?.title ?? "Meeting"}
        </h1>

        {meeting.data && (
          <p className="mt-2 text-sm text-muted">
            {formatDate(meeting.data.created_at)}
            {" · "}
            {formatDuration(meeting.data.duration_seconds)}
          </p>
        )}
      </header>

      {/* Playback remains accessible while scrolling */}
      <div className="sticky top-3 z-10 rounded-2xl border border-line bg-white p-4 shadow-sm">
        <audio
          key={id}
          ref={player}
          controls
          preload="metadata"
          className="w-full"
          src={`/api/meetings/${id}/audio`}
        />
      </div>

      {error && (
        <p role="alert" className="mt-3 text-red-600">
          {error}
        </p>
      )}

      <div className="vox-meeting-grid">

        <section className="vox-meeting-panel vox-transcript-panel">

        <div className="mb-6 flex items-center gap-2">
          <TextQuote size={18} strokeWidth={1.75} aria-hidden="true" />

          <h2 className="text-lg font-medium">
            Transcript
          </h2>
        </div>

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

        {submit.error && (
          <p role="alert" className="mt-3 text-red-600">
            {submit.error.message}
          </p>
        )}

        {/* Provider processing state */}
        {(transcript.isLoading ||
          data?.status === "processing" ||
          data?.status === "queued") &&
          !transcript.error && (
            <div
              role="status"
              className="flex items-center gap-3 py-8 text-muted"
            >
              <LoaderCircle
                size={18}
                className="animate-spin"
              />

              Transcribing your recording…
            </div>
          )}

        {transcript.error && (
          <div>
            <p className="mb-3 text-red-600">
              {transcript.error.message}
            </p>

            <button
              className="btn-secondary"
              onClick={() => void transcript.refetch()}
            >
              Retry
            </button>
          </div>
        )}

        {data?.status === "failed" && (
          <p role="alert" className="text-red-600">
            Transcription failed. Your audio is preserved.
          </p>
        )}

        {/* Timestamp-linked transcript segments */}
        {data?.status === "completed" && (
          <div className="space-y-3">

            {data.segments.length === 0 && (
              <p className="text-muted">
                {data.text || "No speech detected."}
              </p>
            )}

            {data.segments.map((segment) => (
              <button
                key={segment.id}
                id={`segment-${segment.id}`}
                onClick={() => {
                  if (segment.has_timing === false) {
                    return;
                  }
                  setHighlighted(segment.id);
                  void seek(segment.start);
                }}
                className={`
                  group flex w-full items-start gap-5
                  rounded-xl p-4 text-left transition-colors
                  ${
                    highlighted === segment.id
                      ? "bg-highlight"
                      : "hover:bg-hover"
                  }
                `}
              >
                <span className="mt-1 shrink-0 font-mono text-xs text-muted">
                  {segment.has_timing === false
                    ? "Untimed"
                    : formatDuration(segment.start / 1000)}
                </span>

                <span className="flex-1">
                  <span className="mb-2 block text-sm font-semibold">
                    {segment.speaker ?? "Unknown speaker"}
                  </span>

                  <span className="block text-[15px] leading-7 text-neutral-700">
                    {segment.text}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        </section>

        {data?.status === "completed" && (
          <InsightsPanel
            id={id}
            segments={data.segments}
            onJump={jumpToEvidence}
          />
        )}

      </div>
    </main>
  );
}