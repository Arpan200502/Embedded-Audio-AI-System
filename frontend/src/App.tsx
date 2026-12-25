import { useEffect, useRef, useState } from "react";

type Status = "idle" | "connecting" | "recording" | "stopping";

interface Turn {
  type: "turn";
  id: number;
  speaker: string | null;
  text: string;
  final: boolean;
}

type ServerEvent = Turn | { type: "ready" };

function App() {
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Record<number, Turn>>({});
  const [error, setError] = useState("");

  const socket = useRef<WebSocket | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const processor = useRef<AudioWorkletNode | null>(null);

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

        ws.send(event.data);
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

  function stopRecording() {
    setStatus("stopping");
    processor.current?.port.postMessage("flush");
  }

  return (
    <main>
      <h1>Live Transcription</h1>

      <p>Status: {status}</p>

      <button
        onClick={startRecording}
        disabled={status !== "idle"}
      >
        Start Recording
      </button>

      <button
        onClick={stopRecording}
        disabled={status !== "recording"}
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