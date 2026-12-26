import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  ChevronDown,
} from "lucide-react";
import { formatDuration } from "../../utils/format";
import {
  AudioPlayerContext,
  useAudioPlayer,
} from "./audioPlayerContext";
import type {
  AudioPlayerContextValue,
  AudioState,
} from "./audioPlayerContext";

export function AudioPlayerProvider({
  children,
  meetingId,
}: {
  children: ReactNode;
  meetingId: string | null;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioRevision, setAudioRevision] = useState(0);
  const [state, setState] = useState<AudioState>({
    currentTime: 0,
    duration: 0,
    paused: true,
    waiting: false,
    volume: 1,
    muted: false,
    playbackRate: 1,
    error: false,
  });

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.pause();
    audio.currentTime = 0;
    setState((current) => ({
      ...current,
      currentTime: 0,
      duration: 0,
      paused: true,
      waiting: false,
      error: false,
    }));
  }, [meetingId]);

  const refreshAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setState((current) => ({
      ...current,
      currentTime: 0,
      duration: 0,
      paused: true,
      waiting: false,
      error: false,
    }));
    // Change the source only after the server has published a new recording.
    setAudioRevision((revision) => revision + 1);
  }, []);

  const bindAudio = useCallback((audio: HTMLAudioElement | null) => {
    audioRef.current = audio;
    if (!audio) {
      return;
    }

    const update = () => {
      setState((current) => ({
        ...current,
        currentTime: Number.isFinite(audio.currentTime)
          ? audio.currentTime
          : 0,
        duration: Number.isFinite(audio.duration)
          ? audio.duration
          : 0,
        paused: audio.paused,
        waiting: false,
        volume: audio.volume,
        muted: audio.muted,
        playbackRate: audio.playbackRate,
      }));
    };

    const waiting = () => {
      setState((current) => ({ ...current, waiting: true }));
    };
    const errored = () => {
      setState((current) => ({ ...current, error: true, waiting: false }));
    };

    const events = [
      "loadedmetadata",
      "durationchange",
      "timeupdate",
      "play",
      "pause",
      "ended",
      "canplay",
      "volumechange",
      "ratechange",
    ] as const;

    for (const event of events) {
      audio.addEventListener(event, update);
    }
    audio.addEventListener("waiting", waiting);
    audio.addEventListener("error", errored);

    update();

    return () => {
      for (const event of events) {
        audio.removeEventListener(event, update);
      }
      audio.removeEventListener("waiting", waiting);
      audio.removeEventListener("error", errored);
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
    };
  }, []);

  const seek = useCallback(
    (milliseconds: number, play = false) => {
      const audio = audioRef.current;
      if (!audio) {
        return;
      }
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      const seconds = Math.max(0, milliseconds / 1000);
      audio.currentTime = duration > 0
        ? Math.min(seconds, duration)
        : seconds;
      if (play) {
        void audio.play().catch(() => {
          setState((current) => ({ ...current, error: true }));
        });
      }
    },
    []
  );

  const toggle = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    if (audio.paused) {
      void audio.play().catch(() => {
        setState((current) => ({ ...current, error: true }));
      });
    } else {
      audio.pause();
    }
  }, []);

  const skip = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
    const next = audio.currentTime + seconds;
    audio.currentTime = duration > 0
      ? Math.min(Math.max(next, 0), duration)
      : Math.max(next, 0);
  }, []);

  const setVolume = useCallback((value: number) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.volume = Math.min(1, Math.max(0, value));
  }, []);

  const setMuted = useCallback((value: boolean) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.muted = value;
  }, []);

  const setPlaybackRate = useCallback((value: number) => {
    const audio = audioRef.current;
    if (!audio) {
      return;
    }
    audio.playbackRate = value;
  }, []);

  const value: AudioPlayerContextValue = {
    ...state,
    audioRevision,
    seek,
    toggle,
    skip,
    refreshAudio,
    setVolume,
    setMuted,
    setPlaybackRate,
  };

  return (
    <AudioPlayerContext.Provider value={value}>
      {children}
      {meetingId && (
        <audio
          ref={bindAudio}
          preload="metadata"
          src={`/api/meetings/${meetingId}/audio?revision=${audioRevision}`}
          hidden
        />
      )}
    </AudioPlayerContext.Provider>
  );
}

export function AudioDock() {
  const player = useAudioPlayer();

  const duration = player.duration;
  const progress = duration > 0
    ? Math.min(100, (player.currentTime / duration) * 100)
    : 0;

  return (
    <AnimatePresence>
      <motion.section
        className="vox-audio-dock"
        aria-label="Audio player"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        transition={{
          type: "spring",
          stiffness: 360,
          damping: 32,
          mass: 0.85,
        }}
      >
        <button
          type="button"
          className="vox-audio-icon-button"
          aria-label="Skip back 10 seconds"
          title="Back 10 seconds"
          onClick={() => player.skip(-10)}
        >
          <RotateCcw size={17} strokeWidth={1.75} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="vox-audio-play"
          aria-label={player.paused ? "Play" : "Pause"}
          title={player.paused ? "Play" : "Pause"}
          onClick={player.toggle}
        >
          {player.paused
            ? <Play size={17} fill="currentColor" aria-hidden="true" />
            : <Pause size={17} fill="currentColor" aria-hidden="true" />}
        </button>

        <button
          type="button"
          className="vox-audio-icon-button"
          aria-label="Skip forward 10 seconds"
          title="Forward 10 seconds"
          onClick={() => player.skip(10)}
        >
          <RotateCw size={17} strokeWidth={1.75} aria-hidden="true" />
        </button>

        <span className="vox-audio-time">
          {formatDuration(Math.floor(player.currentTime))}
        </span>

        <input
          className="vox-audio-progress"
          type="range"
          min={0}
          max={duration > 0 ? duration : 0}
          step={0.1}
          value={Math.min(player.currentTime, duration || 0)}
          aria-label="Playback position"
          onChange={(event) =>
            player.seek(Number(event.target.value) * 1000)
          }
        />

        <span className="vox-audio-progress-fill" style={{ width: `${progress}%` }} />

        <span className="vox-audio-time">
          {duration > 0 ? formatDuration(Math.floor(duration)) : "0:00"}
        </span>

        <select
          className="vox-audio-speed"
          aria-label="Playback speed"
          value={player.playbackRate}
          onChange={(event) =>
            player.setPlaybackRate(Number(event.target.value))
          }
        >
          {[0.5, 0.75, 1, 1.25, 1.5, 1.75, 2].map((speed) => (
            <option key={speed} value={speed}>
              {speed}x
            </option>
          ))}
        </select>

        <details className="vox-audio-volume">
          <summary
            aria-label="Volume"
            title="Volume"
          >
            {player.muted || player.volume === 0
              ? <VolumeX size={17} strokeWidth={1.75} aria-hidden="true" />
              : <Volume2 size={17} strokeWidth={1.75} aria-hidden="true" />}
            <ChevronDown size={12} strokeWidth={1.75} aria-hidden="true" />
          </summary>
          <div className="vox-audio-volume-popover">
            <button
              type="button"
              className="vox-audio-mute"
              onClick={() => player.setMuted(!player.muted)}
            >
              {player.muted ? "Unmute" : "Mute"}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={player.volume}
              aria-label="Volume"
              onChange={(event) =>
                player.setVolume(Number(event.target.value))
              }
            />
          </div>
        </details>

        {player.waiting && (
          <span className="vox-audio-buffering" role="status">
            Buffering
          </span>
        )}
        {player.error && (
          <span className="vox-audio-error" role="alert">
            Audio unavailable
          </span>
        )}
      </motion.section>
    </AnimatePresence>
  );
}
