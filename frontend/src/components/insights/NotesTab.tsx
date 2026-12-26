import { useState } from "react";
import { Copy, FileText } from "lucide-react";
import type { Transcript } from "../../api/transcripts";
import type {
  AnalysisStatus,
  MeetingInsights,
} from "../../types/intelligence";
import { Button, EmptyState, Skeleton } from "../ui/UI";
import AnalysisActivity from "./AnalysisActivity";
import EvidenceChip from "./EvidenceChip";

type Props = {
  insights: MeetingInsights | null;
  meetingTitle: string;
  loading: boolean;
  loadError: Error | null;
  analysisPending: boolean;
  analysisError: Error | null;
  analysisStatus: AnalysisStatus | undefined;
  segments: Transcript["segments"];
  onGenerate: () => void;
  onRetryLoad: () => void;
  onSwitchTab: (tab: "Insights" | "Tasks") => void;
  onJump: (reference: number) => void;
};

export default function NotesTab({
  insights,
  meetingTitle,
  loading,
  loadError,
  analysisPending,
  analysisError,
  analysisStatus,
  segments,
  onGenerate,
  onRetryLoad,
  onSwitchTab,
  onJump,
}: Props) {
  const [copyState, setCopyState] = useState("");

  async function copyNotes() {
    if (!insights) {
      return;
    }
    const text = [
      insights.meeting_title || meetingTitle,
      "",
      "Executive summary",
      ...insights.summary.map(
        (item) => `${item.topic}\n${item.text}`,
      ),
    ].join("\n\n");

    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard access is unavailable.");
      }
      await navigator.clipboard.writeText(text);
      setCopyState("Notes copied");
    } catch {
      setCopyState("Could not copy notes");
    }
    window.setTimeout(() => setCopyState(""), 2200);
  }

  if (loading && !insights) {
    return (
      <div className="vox-tab-skeleton" aria-label="Loading meeting notes">
        <Skeleton className="h-6 w-2/5 rounded-md" />
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </div>
    );
  }

  if (loadError && !insights) {
    return (
      <div className="vox-empty-tab">
        <p className="vox-form-error" role="alert">{loadError.message}</p>
        <Button variant="secondary" size="small" onClick={onRetryLoad}>
          Retry loading notes
        </Button>
      </div>
    );
  }

  if (!insights && analysisPending) {
    return (
      <div className="vox-tab-skeleton" aria-label="Generating meeting notes">
        <AnalysisActivity
          pending={analysisPending}
          hasInsights={false}
          status={analysisStatus}
          error={analysisError}
          onRetry={onGenerate}
        />
        <Skeleton className="h-6 w-2/5 rounded-md" />
        <Skeleton className="h-20 rounded-xl" />
        <Skeleton className="h-20 rounded-xl" />
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="vox-empty-tab">
        <EmptyState
          icon={<FileText size={20} />}
          title="No meeting notes yet"
          description="Generate notes from the completed transcript."
        />
        <AnalysisActivity
          pending={analysisPending}
          hasInsights={false}
          status={analysisStatus}
          error={analysisError}
          onRetry={onGenerate}
        />
        <Button
          variant="primary"
          disabled={analysisPending}
          onClick={onGenerate}
        >
          Generate notes
        </Button>
      </div>
    );
  }

  return (
    <div className="vox-notes-document">
      <header className="vox-notes-toolbar">
        <div>
          <span className="vox-eyebrow">Meeting notes</span>
          <h2>{insights.meeting_title || meetingTitle}</h2>
        </div>
        <div className="vox-notes-actions">
          <Button
            variant="ghost"
            size="small"
            aria-label="Copy notes"
            onClick={() => void copyNotes()}
          >
            <Copy size={14} aria-hidden="true" />
            Copy
          </Button>
          <Button
            variant="secondary"
            size="small"
            disabled={analysisPending}
            onClick={onGenerate}
          >
            {analysisPending ? "Updating…" : "Update notes"}
          </Button>
        </div>
      </header>

      {copyState && (
        <p className="vox-copy-feedback" role="status">{copyState}</p>
      )}

      {insights.stale && (
        <div className="vox-stale-notice" role="status">
          Transcript updated. Your AI notes may be outdated.
          <Button
            variant="secondary"
            size="small"
            disabled={analysisPending}
            onClick={onGenerate}
          >
            Update insights
          </Button>
        </div>
      )}

      <AnalysisActivity
        pending={analysisPending}
        hasInsights
        status={analysisStatus}
        error={analysisError}
        onRetry={onGenerate}
      />

      <section className="vox-notes-summary" aria-labelledby="notes-summary-title">
        <h3 id="notes-summary-title">Executive summary</h3>
        {insights.summary.length ? (
          <div className="vox-notes-topics">
            {insights.summary.map((item, index) => (
              <article className="vox-note-topic" key={`${item.topic}-${index}`}>
                <h4>{item.topic}</h4>
                <p>{item.text}</p>
                <EvidenceChip
                  evidence={item.evidence}
                  segments={segments}
                  onJump={onJump}
                />
              </article>
            ))}
          </div>
        ) : (
          <p className="vox-muted-copy">
            No summary was available for this meeting.
          </p>
        )}
      </section>

      <footer className="vox-notes-footer">
        <span className="vox-muted-copy">Generated from the meeting transcript</span>
        <div>
          <Button
            variant="ghost"
            size="small"
            onClick={() => onSwitchTab("Insights")}
          >
            View insights
          </Button>
          <Button
            variant="ghost"
            size="small"
            onClick={() => onSwitchTab("Tasks")}
          >
            View checklist
          </Button>
        </div>
      </footer>
    </div>
  );
}
