import { useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Pause, Play, Square } from "lucide-react";
import AudioWaveform from "./AudioWaveform";
import { IslandMicrophoneTrigger } from "./MicrophoneSelector";
import { useAppearance } from "../../hooks/appearance";
import type { RecordingStatus } from "./types";

type Props = {
  microphoneLabel: string;
  analyser: AnalyserNode | null;
  status: RecordingStatus;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
};

export default function RecordingIsland({
  microphoneLabel,
  analyser,
  status,
  onPause,
  onResume,
  onStop,
}: Props) {
  const [host] = useState<HTMLElement | null>(() =>
    document.getElementById("vox-recording-island-region"),
  );
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  const isPaused = status === "paused";
  const canPause = status === "recording" || status === "paused";
  const canStop = canPause;

  const island = (
    <motion.section
      className="vox-rec-island"
      aria-label="Recording controls"
      initial={reduceMotion ? false : { opacity: 0, y: 14, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }
      }
    >
      <IslandMicrophoneTrigger label={microphoneLabel} />
      <span className="vox-rec-island-sep" aria-hidden="true" />
      <div className="vox-rec-island-waveform">
        <AudioWaveform analyser={analyser} active={status === "recording"} />
      </div>
      <span className="vox-rec-island-sep" aria-hidden="true" />
      <button
        type="button"
        className="vox-rec-island-pause"
        onClick={isPaused ? onResume : onPause}
        disabled={!canPause}
        aria-label={isPaused ? "Resume recording" : "Pause recording"}
        title={isPaused ? "Resume recording" : "Pause recording"}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={isPaused ? "play" : "pause"}
            className="vox-rec-island-icon"
            initial={reduceMotion ? false : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.6 }}
            transition={reduceMotion ? { duration: 0 } : { duration: 0.11 }}
          >
            {isPaused ? (
              <Play size={15} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
            ) : (
              <Pause size={15} strokeWidth={1.8} fill="currentColor" aria-hidden="true" />
            )}
          </motion.span>
        </AnimatePresence>
        <span className="vox-rec-island-pause-label">
          {isPaused ? "Resume" : "Pause"}
        </span>
      </button>
      <button
        type="button"
        className="vox-rec-island-stop"
        onClick={onStop}
        disabled={!canStop}
        aria-label="Stop recording"
        title="Stop recording"
      >
        <Square size={12} strokeWidth={2.2} fill="currentColor" aria-hidden="true" />
        <span className="vox-rec-stop-full">Stop recording</span>
        <span className="vox-rec-stop-short">Stop</span>
      </button>
    </motion.section>
  );

  return host ? createPortal(island, host) : null;
}
