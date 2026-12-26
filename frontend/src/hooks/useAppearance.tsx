import {
  createContext,
  useContext,
  useEffect,
  useState,
} from "react";
import type { Dispatch, SetStateAction, ReactNode } from "react";
import type { WallpaperId } from "../config/wallpapers";

export type AppearancePreferences = {
  wallpaper: WallpaperId;
  glassOpacity: number;
  backgroundBlur: number;
  reduceMotion: boolean;
  reduceTransparency: boolean;
};

const STORAGE_KEY = "vox.appearance.v1";

export const DEFAULT_APPEARANCE: AppearancePreferences = {
  wallpaper: "coastal-lake",
  glassOpacity: 52,
  backgroundBlur: 2,
  reduceMotion: false,
  reduceTransparency: false,
};

function normalize(value: unknown): AppearancePreferences {
  if (!value || typeof value !== "object") {
    return DEFAULT_APPEARANCE;
  }

  const record = value as Record<string, unknown>;
  const validWallpapers: WallpaperId[] = [
    "coastal-lake",
    "misty-forest",
    "pearl-silk",
    "ivory-dunes",
    "monterey",
    "plain-white",
  ];

  return {
    wallpaper: validWallpapers.includes(record.wallpaper as WallpaperId)
      ? record.wallpaper as WallpaperId
      : DEFAULT_APPEARANCE.wallpaper,
    glassOpacity:
      typeof record.glassOpacity === "number"
        ? Math.min(88, Math.max(52, record.glassOpacity))
        : DEFAULT_APPEARANCE.glassOpacity,
    backgroundBlur:
      typeof record.backgroundBlur === "number"
        ? Math.min(12, Math.max(0, record.backgroundBlur))
        : DEFAULT_APPEARANCE.backgroundBlur,
    reduceMotion:
      typeof record.reduceMotion === "boolean"
        ? record.reduceMotion
        : DEFAULT_APPEARANCE.reduceMotion,
    reduceTransparency:
      typeof record.reduceTransparency === "boolean"
        ? record.reduceTransparency
        : DEFAULT_APPEARANCE.reduceTransparency,
  };
}

function loadPreferences(): AppearancePreferences {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved ? normalize(JSON.parse(saved)) : DEFAULT_APPEARANCE;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

type AppearanceContextValue = {
  preferences: AppearancePreferences;
  setPreferences: Dispatch<SetStateAction<AppearancePreferences>>;
  restoreDefaults: () => void;
};

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

export function AppearanceProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [preferences, setPreferences] =
    useState<AppearancePreferences>(loadPreferences);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(preferences)
      );
    } catch {
      // Preferences remain usable for the current session.
    }

    const root = document.documentElement;
    const navAlpha = preferences.reduceTransparency
      ? 1
      : preferences.glassOpacity / 100;
    const workspaceAlpha = preferences.reduceTransparency
      ? 1
      : Math.min(0.78, 0.58 + preferences.glassOpacity / 500);

    root.style.setProperty("--vox-glass-nav-alpha", String(navAlpha));
    root.style.setProperty("--vox-glass-workspace-alpha", String(workspaceAlpha));
    root.style.setProperty("--vox-wallpaper-blur", `${preferences.backgroundBlur}px`);

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    root.classList.toggle(
      "vox-reduced-motion",
      preferences.reduceMotion || media.matches
    );
  }, [preferences]);

  function restoreDefaults() {
    setPreferences({ ...DEFAULT_APPEARANCE });
  }

  return (
    <AppearanceContext.Provider
      value={{ preferences, setPreferences, restoreDefaults }}
    >
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) {
    throw new Error("useAppearance must be used inside AppearanceProvider");
  }
  return context;
}
