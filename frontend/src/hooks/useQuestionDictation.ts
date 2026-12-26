import { useEffect, useRef, useState } from "react";

type Session = { stop: () => void; cancel: () => void };
type Phase = "idle" | "starting" | "listening" | "finishing";
const disclosure = "Dictation sends microphone audio to AssemblyAI for up to 60 seconds.";

export function useQuestionDictation(active: boolean, draft: string, update: (text: string) => void) {
  const session = useRef<Session | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [notice, setNotice] = useState("");
  const supported = !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== "undefined";

  useEffect(() => {
    if (!active) return;
    function cancel() { session.current?.cancel(); }
    function visibility() { if (document.hidden) cancel(); }
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", cancel);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", cancel);
      cancel();
    };
  }, [active]);

  async function toggle() {
    if (session.current) {
      session.current.stop();
      return;
    }
    if (!active || !supported) return;
    let stream: MediaStream | undefined;
    let context: AudioContext | undefined;
    let processor: AudioWorkletNode | undefined;
    let socket: WebSocket | undefined;
    let timer: number | undefined;
    let listening = false;
    let stopping = false;
    let clipped = false;
    const turns = new Map<number, string>();
    const prefix = draft && !/\s$/.test(draft) ? draft + " " : draft;
    const current: Session = { stop, cancel: () => finish("") };
    session.current = current;
    setNotice("");
    setPhase("starting");

    function releaseMic() {
      stream?.getTracks().forEach(track => track.stop());
      processor?.port.close();
      processor?.disconnect();
      if (context && context.state !== "closed") void context.close().catch(() => undefined);
      stream = undefined;
      processor = undefined;
      context = undefined;
    }
    function finish(message: string) {
      if (session.current !== current) return;
      session.current = null;
      window.clearTimeout(timer);
      releaseMic();
      socket?.close();
      setNotice(message);
      setPhase("idle");
    }
    function stop() {
      if (session.current !== current || stopping) return;
      if (!listening || !processor) return finish("");
      stopping = true;
      setPhase("finishing");
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish("Final text timed out. Review your draft."), 12000);
      processor.port.postMessage("flush");
      stream?.getTracks().forEach(track => track.stop());
    }

    try {
      const audio = new AudioContext({ sampleRate: 16000 });
      context = audio;
      await audio.resume();
      if (session.current !== current) return;
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (session.current !== current) {
        mic.getTracks().forEach(track => track.stop());
        return;
      }
      stream = mic;
      mic.getAudioTracks()[0]?.addEventListener("ended", stop);
      await audio.audioWorklet.addModule("/pcm-processor.js");
      if (session.current !== current) return;
      const source = audio.createMediaStreamSource(mic);
      const node = new AudioWorkletNode(audio, "pcm-processor");
      processor = node;
      const silent = audio.createGain();
      silent.gain.value = 0;
      const url = new URL("/ws/ask", window.location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(url);
      socket = ws;
      timer = window.setTimeout(() => finish("Could not start AssemblyAI. Try again."), 22000);
      ws.onclose = event => finish(event.reason || "Voice connection lost. Check the backend and try again.");
      node.port.onmessage = event => {
        if (session.current !== current || ws.readyState !== WebSocket.OPEN) return;
        if (event.data === "flushed") {
          releaseMic();
          ws.send("STOP");
        } else if (event.data instanceof ArrayBuffer) {
          if (ws.bufferedAmount > 96000) return finish("Connection too slow. Review your draft.");
          ws.send(event.data);
        }
      };
      ws.onmessage = event => {
        if (session.current !== current) return;
        try {
          const msg: { type: string; id?: number; text?: string } = JSON.parse(event.data);
          if (msg.type === "ready" && !listening) {
            listening = true;
            source.connect(node).connect(silent).connect(audio.destination);
            setPhase("listening");
            window.clearTimeout(timer);
            timer = window.setTimeout(stop, 60000);
          } else if (msg.type === "turn" && typeof msg.id === "number" && msg.text?.trim()) {
            // Partial and final updates share a turn ID. Replace instead of appending.
            turns.set(msg.id, msg.text.trim());
            const text = prefix + Array.from(turns.values()).join(" ");
            clipped = text.length > 1000;
            update(text.slice(0, 1000).replace(/[\uD800-\uDBFF]$/, ""));
            if (text.length >= 1000) stop();
          } else if (msg.type === "done") {
            finish(!turns.size ? "No speech detected. Try again." :
              clipped ? "Question shortened to 1,000 characters. Review before asking." : "");
          }
        } catch {
          finish("Could not process dictation. Try again.");
        }
      };
    } catch (error) {
      finish(error instanceof DOMException && error.name === "NotAllowedError"
        ? "Allow microphone access to dictate." : "Could not start dictation. Check your microphone.");
    }
  }

  const busy = phase !== "idle";
  const label = phase === "starting" ? "Cancel dictation" : busy ? "Stop dictation" : "Dictate question with AssemblyAI";
  const message = !supported ? "Microphone unavailable. Use localhost or HTTPS."
    : phase === "starting" ? "Connecting to AssemblyAI…"
    : phase === "listening" ? "Listening… Press stop to finish."
    : phase === "finishing" ? "Finishing dictation…"
    : notice || disclosure;
  return { busy, ready: supported && phase !== "finishing", message, label, toggle };
}
