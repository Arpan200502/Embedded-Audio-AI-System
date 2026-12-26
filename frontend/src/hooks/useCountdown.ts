import { useEffect, useState } from "react";

// Re-render once per second while a rate-limit window is active.
export function useCountdown(until: number | null): number {
  const [, setTick] = useState(0);

  useEffect(() => {
    if (until === null || until <= Date.now()) {
      return;
    }
    const timer = window.setInterval(() => {
      if (Date.now() >= until) {
        window.clearInterval(timer);
      }
      setTick((value) => value + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);

  if (until === null) {
    return 0;
  }
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}
