import { useEffect, useRef, useState } from "react";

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

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Record<number, Turn>>({});
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(0);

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

  async function startRecording() {
    setError("");
    setTurns({});
    setDuration(0);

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

      const ws = new WebSocket(
        "ws://127.0.0.1:8000/ws/live"
      );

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
    <main>
      <h1>Live Transcription</h1>

      <p>Status: {status}</p>

      <h2>{formatDuration(duration)}</h2>

      <button
        onClick={startRecording}
        disabled={status !== "idle"}
      >
        Start Recording
      </button>

      <button
        onClick={
          status === "paused"
            ? resumeRecording
            : pauseRecording
        }
        disabled={
          status !== "recording" &&
          status !== "paused"
        }
      >
        {status === "paused" ? "Resume" : "Pause"}
      </button>

      <button
        onClick={stopRecording}
        disabled={
          status !== "recording" &&
          status !== "paused"
        }
      >
        Stop Recording
      </button>

      {error && <p role="alert">{error}</p>}

      <hr />

      {Object.values(turns).map((turn) => (
        <div key={turn.id}>
          <strong>
            {turn.speaker
              ? `Speaker ${turn.speaker}`
              : "Speaker"}
          </strong>

          <p style={{ opacity: turn.final ? 1 : 0.6 }}>
            {turn.text}
          </p>
        </div>
      ))}
    </main>
  );
}

export default App;