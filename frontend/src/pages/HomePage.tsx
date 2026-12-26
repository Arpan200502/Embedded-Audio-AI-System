import { useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  FileAudio,
  History,
  Mic,
  Search,
  Upload,
} from "lucide-react";
import { startTranscript } from "../api/transcripts";
import { historyList, uploadAudio } from "../api/meetings";
import { formatDate, formatDuration } from "../utils/format";
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingSpinner,
  SearchInput,
  Surface,
} from "../components/ui/UI";

export default function HomePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const filter = searchParams.get("filter") ?? "All meetings";
  const input = useRef<HTMLInputElement>(null);

  const history = useQuery({
    queryKey: ["meetings"],
    queryFn: historyList,
    refetchOnMount: "always",
  });

  const upload = useMutation({
    mutationFn: uploadAudio,
    onSuccess: async (meeting) => {
      try {
        await startTranscript(meeting.id);
      } catch {
        // The meeting page provides the retry state.
      }
      await history.refetch();
      navigate(`/meetings/${meeting.id}`);
    },
  });

  const rows = history.data ?? [];
  const interrupted = rows.filter((meeting) => meeting.status === "interrupted");

  const visible = rows.filter((meeting) => {
    if (filter === "Interrupted" && meeting.status !== "interrupted") {
      return false;
    }
    if (filter === "Uploads" && meeting.source !== "upload") {
      return false;
    }
    const content = `${meeting.title} ${meeting.status}`.toLowerCase();
    return content.includes(search.trim().toLowerCase());
  });

  return (
    <div className="vox-page">
      <header className="vox-page-header">
        <div>
          <h1 className="vox-page-title">{filter}</h1>
          <p className="vox-page-meta">{visible.length} meetings</p>
        </div>

        <div className="vox-header-actions">
          <input
            ref={input}
            hidden
            type="file"
            accept=".mp3,.wav,.m4a,.webm"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                upload.mutate(file);
              }
              event.target.value = "";
            }}
          />
          <Button
            variant="secondary"
            disabled={upload.isPending}
            onClick={() => input.current?.click()}
          >
            <Upload size={17} strokeWidth={1.75} aria-hidden="true" />
            {upload.isPending ? "Uploading…" : "Upload audio"}
          </Button>
        </div>
      </header>

      {upload.error && (
        <ErrorState
          message={upload.error.message}
          onRetry={() => input.current?.click()}
        />
      )}

      {interrupted.length > 0 && filter !== "Interrupted" && (
        <Link to="/?filter=Interrupted" className="vox-interrupted-banner">
          <span className="vox-interrupted-icon" aria-hidden="true">
            <History size={20} strokeWidth={1.75} />
          </span>
          <span className="vox-interrupted-copy">
            <strong>Interrupted recordings</strong>
            <span>{interrupted.length} recordings available for recovery.</span>
          </span>
          <ArrowUpRight size={18} aria-hidden="true" />
        </Link>
      )}

      <div className="vox-search-wrap">
        <Search size={17} strokeWidth={1.75} className="vox-search-icon" aria-hidden="true" />
        <SearchInput
          className="vox-search"
          aria-label="Search meetings"
          placeholder="Search meetings"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {history.isPending && (
        <Surface className="vox-meeting-list">
          {[1, 2, 3, 4].map((item) => (
            <div className="vox-meeting-skeleton" key={item} aria-hidden="true" />
          ))}
          <LoadingSpinner label="Loading meetings…" />
        </Surface>
      )}

      {history.isError && (
        <ErrorState
          message="Could not load your meetings."
          onRetry={() => void history.refetch()}
        />
      )}

      {history.isSuccess && !visible.length && (
        <EmptyState
          icon={rows.length ? <Search size={22} /> : <Mic size={22} />}
          title={rows.length ? "No matching meetings" : "Your workspace is ready"}
          description={
            rows.length
              ? "Try another search or filter."
              : "Record a meeting or upload an audio file."
          }
        />
      )}

      {history.isSuccess && visible.length > 0 && (
        <Surface className="vox-meeting-list">
          {visible.map((meeting) => {
            const Icon = meeting.source === "upload" ? FileAudio : Mic;
            return (
              <Link
                key={meeting.id}
                to={
                  meeting.status === "interrupted" || meeting.status === "recording"
                    ? "/record"
                    : `/meetings/${meeting.id}`
                }
                className="vox-meeting-row"
              >
                <span className="vox-meeting-icon" aria-hidden="true">
                  <Icon size={18} strokeWidth={1.75} />
                </span>
                <span className="vox-meeting-copy">
                  <strong>{meeting.title}</strong>
                  <span>{formatDate(meeting.created_at)}</span>
                </span>
                <span className="vox-status-badge">
                  {meeting.status.replaceAll("_", " ")}
                </span>
                <span className="vox-meeting-duration">
                  {formatDuration(meeting.duration_seconds)}
                </span>
                <ArrowUpRight
                  size={17}
                  strokeWidth={1.75}
                  className="vox-row-arrow"
                  aria-hidden="true"
                />
              </Link>
            );
          })}
        </Surface>
      )}
    </div>
  );
}
