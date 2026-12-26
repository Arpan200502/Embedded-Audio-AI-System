import { createContext, useContext } from "react";
import type { Dispatch, SetStateAction } from "react";
import type { WallpaperId } from "../config/wallpapers";

export type AppearancePreferences = {
  wallpaper: WallpaperId;
  glassOpacity: number;
  backgroundBlur: number;
  reduceMotion: boolean;
  reduceTransparency: boolean;
};

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  wallpaper: "coastal-lake",
  glassOpacity: 52,
  backgroundBlur: 2,
  reduceMotion: false,
  reduceTransparency: false,
};

export type AppearanceContextValue = {
  preferences: AppearancePreferences;
  setPreferences: Dispatch<SetStateAction<AppearancePreferences>>;
  restoreDefaults: () => void;
};

export const AppearanceContext = createContext<AppearanceContextValue | null>(
  null,
);

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error("useAppearance must be used inside AppearanceProvider");
  }
  return context;
}
