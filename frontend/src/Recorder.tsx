import { useEffect, useRef, useState } from "react";
import { Recovery, SavedText } from "./components/Recovery";
import type { SavedTranscript } from "./components/Recovery";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  Mic,
  Pause,
  Play,
  Square,
} from "lucide-react";
import { Button, IconButton, Surface } from "./components/ui/UI";
type Status =
  | "idle"
  | "connecting"
  | "recording"
  | "paused"
  | "stopping";

interface Turn {
  type: "turn";
  id: number;
  speaker: string | null;
  text: string;
  final: boolean;
}

type ServerEvent =
  | Turn
  | {
      type: "ready";
      meeting_id: string;
      session_id: string;
      offset_ms: number;
      turn_offset: number;
    };

function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);

  const minutes = Math.floor(
    (seconds % 3600) / 60
  );

  const remainingSeconds = seconds % 60;

  return [hours, minutes, remainingSeconds]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

function Recorder() {
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Record<number, Turn>>({});
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(0);
  const [previousTranscript, setPreviousTranscript] =
  useState<SavedTranscript | null>(null);
  const socket = useRef<WebSocket | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const processor = useRef<AudioWorkletNode | null>(null);
  const samplesSent = useRef<number>(0);

  function cleanup() {
    processor.current?.disconnect();

    stream.current?.getTracks().forEach((track) => {
      track.stop();
    });

    if (context.current?.state !== "closed") {
      void context.current?.close();
    }

    processor.current = null;
    stream.current = null;
    context.current = null;
  }

  useEffect(() => {
    return () => {
      socket.current?.close();
      cleanup();
    };
  }, []);

async function startRecording(
  meetingId?: string,
  transcript?: SavedTranscript
) {
  setError("");
  setTurns({});
  setDuration(0);

  // Restore finalized segments when continuing a meeting.
  setPreviousTranscript(transcript ?? null);

  samplesSent.current = 0;

  setStatus("connecting");

  try {
      const audioContext = new AudioContext({
        sampleRate: 16000,
      });

      context.current = audioContext;

      await audioContext.resume();

      const microphone = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });

      stream.current = microphone;

      await audioContext.audioWorklet.addModule(
        "/pcm-processor.js"
      );

      const source =
        audioContext.createMediaStreamSource(microphone);

      const worklet = new AudioWorkletNode(
        audioContext,
        "pcm-processor"
      );

      processor.current = worklet;

      const url = new URL(
        "ws://127.0.0.1:8000/ws/live"
          );

          // Supply the original meeting ID only during recovery.
          if (meetingId) {
            url.searchParams.set("meeting_id", meetingId);
          }

          const ws = new WebSocket(url);

      socket.current = ws;

      worklet.port.onmessage = (event: MessageEvent) => {
        if (ws.readyState !== WebSocket.OPEN) {
          return;
        }

        if (event.data === "flushed") {
          ws.send("STOP");
          cleanup();
          return;
        }

        const chunk = event.data as ArrayBuffer;

        ws.send(chunk);

        const previousSeconds = Math.floor(
          samplesSent.current / 16000
        );

        samplesSent.current += chunk.byteLength / 2;

        const currentSeconds = Math.floor(
          samplesSent.current / 16000
        );

        if (currentSeconds !== previousSeconds) {
          setDuration(currentSeconds);
        }
      };

      ws.onmessage = (event) => {
        const message = JSON.parse(event.data) as ServerEvent;

        if (message.type === "ready") {
          // Restore the timer using the server-confirmed audio duration.
          samplesSent.current = message.offset_ms * 16;

          setDuration(
            Math.floor(message.offset_ms / 1000)
          );
          source.connect(worklet);

          const muted = audioContext.createGain();
          muted.gain.value = 0;

          worklet.connect(muted);
          muted.connect(audioContext.destination);

          setStatus("recording");

          return;
        }

        if (message.type === "turn") {
          setTurns((previous) => ({
            ...previous,
            [message.id]: message,
          }));
        }
      };

      ws.onerror = () => {
        setError("Unable to establish transcription connection.");
      };

      ws.onclose = (event) => {
        cleanup();
        socket.current = null;
        setStatus("idle");

        if (event.code !== 1000) {
          setError(event.reason || "Connection interrupted.");
        }
      };
    } catch (err) {
      cleanup();
      socket.current?.close();
      setStatus("idle");

      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError("Microphone permission denied.");
      } else {
        setError("Unable to initialize microphone or audio processing.");
      }
    }
  }

  function resumeRecording() {
  if (status !== "paused") {
    return;
  }
  

  if (socket.current?.readyState !== WebSocket.OPEN) {
    setError("Recording connection is unavailable.");
    return;
  }

  stream.current?.getAudioTracks().forEach((track) => {
    track.enabled = true;
  });

  processor.current?.port.postMessage("resume");

  setStatus("recording");
}

  function pauseRecording() {
  if (status !== "recording") {
    return;
  }

  processor.current?.port.postMessage("pause");

  stream.current?.getAudioTracks().forEach((track) => {
    track.enabled = false;
  });

  setStatus("paused");
}

  function stopRecording() {
    if (status !== "recording" && status !== "paused") {
      return;
    }

    setStatus("stopping");

    processor.current?.port.postMessage("flush");
  }

  return (
    <main className="vox-page vox-recorder-page">
      {status === "idle" && (
        <Link to="/" className="vox-back-link">
          <ChevronLeft size={16} aria-hidden="true" />
          Back to meetings
        </Link>
      )}
      <header className="vox-recorder-header">
        <div>
          <p className="vox-page-meta">Live transcription</p>
          <h1 className="vox-page-title">{formatDuration(duration)}</h1>
        </div>
        <span className={`vox-recording-status vox-recording-status-${status}`}>
          {status}
        </span>
      </header>
      {status === "idle" && (
        <Recovery
          onResume={(id, transcript) => {
            void startRecording(id, transcript);
          }}
        />
      )}
      <Surface className="vox-recorder-controls">
        <Button
          variant="record"
          size="large"
          onClick={() => void startRecording()}
          disabled={status !== "idle"}
        >
          <Mic size={20} strokeWidth={1.75} aria-hidden="true" />
          Start recording
        </Button>

        <IconButton
          label={status === "paused" ? "Resume recording" : "Pause recording"}
          disabled={status !== "recording" && status !== "paused"}
          onClick={
            status === "paused"
              ? resumeRecording
              : pauseRecording
          }
        >
          {status === "paused"
            ? <Play size={19} strokeWidth={1.75} aria-hidden="true" />
            : <Pause size={19} strokeWidth={1.75} aria-hidden="true" />}
        </IconButton>

        <IconButton
          label="Stop recording"
          disabled={status !== "recording" && status !== "paused"}
          onClick={stopRecording}
        >
          <Square size={18} strokeWidth={1.75} aria-hidden="true" />
        </IconButton>
      </Surface>

      {error && <p className="vox-recorder-error" role="alert">{error}</p>}

      <div className="vox-recorder-divider" />
        {previousTranscript && (
          <Surface className="vox-recorder-transcript">
            <h3>Previous recording</h3>
            <SavedText data={previousTranscript} />
          </Surface>
        )}
      <Surface className="vox-live-transcript">
        {Object.values(turns).map((turn) => (
          <div className="vox-live-turn" key={turn.id}>
            <strong>
              {turn.speaker
                ? `Speaker ${turn.speaker}`
                : "Speaker"}
            </strong>
            <p style={{ opacity: turn.final ? 1 : 0.58 }}>
              {turn.text}
            </p>
          </div>
        ))}
      </Surface>
    </main>
  );
}

export default Recorder;