import { createContext, useContext } from "react";

export type AudioState = {
  currentTime: number;
  duration: number;
  paused: boolean;
  waiting: boolean;
  volume: number;
  muted: boolean;
  playbackRate: number;
  error: boolean;
};

export type AudioPlayerContextValue = AudioState & {
  audioRevision: number;
  readonly audioRef: { readonly current: HTMLAudioElement | null };
  seek: (milliseconds: number, play?: boolean) => void;
  toggle: () => void;
  skip: (seconds: number) => void;
  refreshAudio: () => void;
  setVolume: (value: number) => void;
  setMuted: (value: boolean) => void;
  setPlaybackRate: (value: number) => void;
};

export const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(
  null,
);

export function useAudioPlayer() {
  const context = useContext(AudioPlayerContext);
  if (!context) {
    throw new Error("useAudioPlayer must be used inside AudioPlayerProvider");
  }
  return context;
}
