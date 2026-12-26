import { useCallback, useEffect, useRef, useState } from "react";

type Options = {
  enabled: boolean;
  itemCount: number;
  finalizedCount: number;
  reduceMotion: boolean;
};

const NEAR_BOTTOM_PX = 80;
const SMOOTH_SCROLL_TIMEOUT_MS = 700;

export function useTranscriptFollow({
  enabled,
  itemCount,
  finalizedCount,
  reduceMotion,
}: Options) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const followingRef = useRef(true);
  const programmaticRef = useRef(false);
  const finalizedRef = useRef(finalizedCount);
  const baselineRef = useRef(finalizedCount);
  const timeoutRef = useRef<number | null>(null);

  const [following, setFollowing] = useState(true);
  const [newFinalized, setNewFinalized] = useState(0);

  useEffect(() => {
    finalizedRef.current = finalizedCount;
  }, [finalizedCount]);

  useEffect(() => {
    if (followingRef.current) {
      baselineRef.current = finalizedCount;
      setNewFinalized(0);
      return;
    }
    setNewFinalized(Math.max(0, finalizedCount - baselineRef.current));
  }, [finalizedCount, following]);

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const scroller = scrollRef.current;
    const content = contentRef.current;
    if (!scroller || !content) {
      return;
    }

    const scrollToBottom = () => {
      scroller.scrollTop = scroller.scrollHeight;
    };

    const handleScroll = () => {
      if (programmaticRef.current) {
        return;
      }

      const distance =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
      const nearBottom = distance <= NEAR_BOTTOM_PX;

      if (nearBottom) {
        if (!followingRef.current) {
          followingRef.current = true;
          setFollowing(true);
          setNewFinalized(0);
        }
        return;
      }

      if (followingRef.current) {
        followingRef.current = false;
        baselineRef.current = finalizedRef.current;
        setFollowing(false);
        setNewFinalized(0);
      }
    };

    scroller.addEventListener("scroll", handleScroll, { passive: true });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        if (followingRef.current && !programmaticRef.current) {
          scrollToBottom();
        }
      });
      resizeObserver.observe(content);
      resizeObserver.observe(scroller);
    }

    if (followingRef.current) {
      scrollToBottom();
    }

    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      resizeObserver?.disconnect();
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
      programmaticRef.current = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !followingRef.current) {
      return;
    }
    const scroller = scrollRef.current;
    if (scroller && !programmaticRef.current) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [enabled, itemCount]);

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    },
    [],
  );

  const jumpToLatest = useCallback(() => {
    const scroller = scrollRef.current;
    followingRef.current = true;
    setFollowing(true);
    setNewFinalized(0);

    if (!scroller) {
      return;
    }

    if (reduceMotion) {
      scroller.scrollTop = scroller.scrollHeight;
      return;
    }

    programmaticRef.current = true;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: "smooth",
    });

    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
    }
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null;
      programmaticRef.current = false;
      if (followingRef.current) {
        scroller.scrollTop = scroller.scrollHeight;
      }
    }, SMOOTH_SCROLL_TIMEOUT_MS);
  }, [reduceMotion]);

  return {
    scrollRef,
    contentRef,
    following,
    newFinalized,
    jumpToLatest,
  };
}
