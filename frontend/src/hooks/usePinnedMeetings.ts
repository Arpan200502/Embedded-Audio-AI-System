import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "vox.pinnedMeetings.v1";
type PinnedState = { ids: string[]; error: string | null };

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every((id: unknown) => typeof id === "string" && id.trim().length > 0);
}

function readPinnedState(): PinnedState {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === null) {
      return { ids: [], error: null };
    }

    let value: unknown;
    try {
      value = JSON.parse(saved);
    } catch {
      window.localStorage.removeItem(STORAGE_KEY);
      return { ids: [], error: "Saved pinned meetings were invalid and have been cleared." };
    }
    if (!isStringArray(value)) {
      window.localStorage.removeItem(STORAGE_KEY);
      return { ids: [], error: "Saved pinned meetings were invalid and have been cleared." };
    }
    return { ids: [...new Set(value)], error: null };
  } catch {
    return { ids: [], error: "Browser storage is unavailable; pinned meetings may not persist." };
  }
}

export function usePinnedMeetings() {
  const [savedState, setSavedState] = useState(readPinnedState);
  const { ids, error } = savedState;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
    } catch {
      queueMicrotask(() => {
        setSavedState((current) => ({
          ...current,
          error: "Browser storage is unavailable; pinned meetings may not persist.",
        }));
      });
    }
  }, [ids]);

  const setIds = useCallback((update: (current: string[]) => string[]) => {
    setSavedState((current) => ({ ...current, ids: update(current.ids) }));
  }, []);

  const pin = useCallback((id: string) => {
    setIds((current) => current.includes(id) ? current : [...current, id]);
  }, [setIds]);

  const unpin = useCallback((id: string) => {
    setIds((current) => current.filter((item) => item !== id));
  }, [setIds]);

  const toggle = useCallback((id: string) => {
    setIds((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );
  }, [setIds]);

  const clearError = useCallback(() => {
    setSavedState((current) => ({ ...current, error: null }));
  }, []);

  return {
    ids,
    error,
    pin,
    unpin,
    toggle,
    clearError,
  };
}
