import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import type { WallpaperId } from "../config/wallpapers";
import {
  AppearanceContext,
  DEFAULT_APPEARANCE,
} from "./appearance";
import type { AppearancePreferences } from "./appearance";

const STORAGE_KEY = "vox.appearance.v1";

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
    const syncMotion = () => {
      root.classList.toggle("vox-reduced-motion", preferences.reduceMotion || media.matches);
    };
    syncMotion();
    media.addEventListener("change", syncMotion);
    return () => media.removeEventListener("change", syncMotion);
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
