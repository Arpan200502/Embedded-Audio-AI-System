import { useEffect, useState } from "react";

interface Meeting {
  id: string;
  source: string;
  status: string;
  created_at: string;
  duration_seconds: number | null;
}

export interface SavedTranscript {
  text: string;
  segments: {
    id: string;
    label?: string | null;
    confirmed?: boolean;
    start?: number;
    end?: number;
    has_timing?: boolean;
    speaker: string | null;
    text: string;
  }[];
}

interface Props {
  onResume: (
    id: string,
    transcript: SavedTranscript
  ) => void;
}

// Render previously finalized transcript segments.
export function SavedText({
  data,
}: {
  data: SavedTranscript;
}) {
  return data.segments.length ? (
    <>
      {data.segments.map((segment) => (
        <p key={segment.id}>
          <strong>
            Speaker {segment.speaker ?? "?"}
          </strong>{" "}
          {segment.text}
        </p>
      ))}
    </>
  ) : (
    <p>{data.text || "No finalized speech yet."}</p>
  );
}

export function Recovery({ onResume }: Props) {
  const [meetings, setMeetings] = useState<Meeting[]>([]);

  const [selected, setSelected] = useState("");

  const [saved, setSaved] =
    useState<SavedTranscript | null>(null);

  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [hidden, setHidden] = useState(false);

  // Discover interrupted recordings when the component mounts.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    let timer: number | undefined;

    async function load(attempt = 0) {
      try {
        const response = await fetch(
          "/api/meetings",
          { signal }
        );

        if (!response.ok) {
          throw new Error();
        }

        const rows: Meeting[] = await response.json();

        if (signal.aborted) {
          return;
        }

        const interrupted = rows.filter(
          (meeting) =>
            meeting.source === "microphone" &&
            meeting.status === "interrupted"
        );

        setMeetings(interrupted);

        // Allow FastAPI time to finalize a recently disconnected socket.
        const stillRecording = rows.some(
          (meeting) => meeting.status === "recording"
        );

        if (attempt < 3 && stillRecording) {
          timer = window.setTimeout(
            () => void load(attempt + 1),
            1500
          );
        }
      } catch {
        if (!signal.aborted) {
          setError("Could not check recording history.");
        }
      }
    }

    void load();

    // Cancel outstanding requests when leaving the recovery screen.
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [refresh]);

  // Retrieve transcript details only when a meeting is selected.
  useEffect(() => {
    if (!selected) {
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;

    async function preview() {
      try {
        const response = await fetch(
          `/api/meetings/${selected}/transcript`,
          { signal }
        );

        if (!response.ok) {
          throw new Error();
        }

        const data: SavedTranscript = await response.json();

        if (!signal.aborted) {
          setSaved(data);
        }
      } catch {
        if (!signal.aborted) {
          setError("Could not load the saved transcript.");
        }
      }
    }

    void preview();

    return () => controller.abort();
  }, [selected]);

  function reset() {
    setSelected("");
    setSaved(null);
    setError("");
    setRefresh((previous) => previous + 1);
  }

  if (hidden) {
    return (
      <button
        onClick={() => {
          setHidden(false);
          reset();
        }}
      >
        Show recovery
      </button>
    );
  }

  return (
    <section className="vox-rec-recovery">
      {error && (
        <p className="vox-rec-recovery-error" role="alert">
          {error}
        </p>
      )}

      {meetings.length > 0 && (
        <h2 className="vox-rec-recovery-title">Interrupted recordings</h2>
      )}

      {meetings.map((meeting) => (
        <div key={meeting.id} className="vox-rec-recovery-item">
          <p className="vox-rec-recovery-meta">
            {new Date(meeting.created_at).toLocaleString()}
            {" · "}
            {meeting.duration_seconds ?? "?"} seconds saved
          </p>

          <div className="vox-rec-recovery-actions">
            <button
              type="button"
              disabled={selected === meeting.id}
              onClick={() => {
                setSaved(null);
                setSelected(meeting.id);
                setError("");
              }}
            >
              View transcript
            </button>

            {selected === meeting.id && saved && (
              <button
                type="button"
                onClick={() =>
                  onResume(meeting.id, saved)
                }
              >
                Resume recording
              </button>
            )}
          </div>

          {selected === meeting.id && saved && (
            <div className="vox-rec-recovery-preview">
              <SavedText data={saved} />
            </div>
          )}
        </div>
      ))}

      <div className="vox-rec-recovery-refresh-row">
        <button type="button" onClick={reset}>
          Refresh history
        </button>

        {meetings.length > 0 && (
          <button type="button" onClick={() => setHidden(true)}>
            Dismiss
          </button>
        )}
      </div>
    </section>
  );
}