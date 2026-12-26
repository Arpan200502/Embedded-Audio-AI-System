import { voxMotion } from "../../config/motion";
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import {
  Check,
  Download,
  Ellipsis,
  ExternalLink,
  FilePenLine,
  Pin,
  PinOff,
  Play,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { analyzeMeeting } from "../../api/intelligence";
import type { Meeting } from "../../types/meeting";
import { useAppearance } from "../../hooks/appearance";
import { isMeetingActive } from "./meetingStatusUtils";

type Props = {
  meeting: Meeting;
  pinned: boolean;
  disabled?: boolean;
  finishing?: boolean;
  onTogglePin: () => void;
  onRename: () => void;
  onDelete: () => void;
  onResume: () => void;
  onFinish: () => void;
};

export default function MeetingActionMenu({
  meeting,
  pinned,
  disabled = false,
  finishing = false,
  onTogglePin,
  onRename,
  onDelete,
  onResume,
  onFinish,
}: Props) {
  const cache = useQueryClient();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  const analysis = useMutation({
    mutationFn: () => analyzeMeeting(meeting.id, meeting.has_insights ?? false),
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ["meetings"] }),
        cache.invalidateQueries({ queryKey: ["meeting", meeting.id] }),
        cache.invalidateQueries({ queryKey: ["insights", meeting.id] }),
        cache.invalidateQueries({ queryKey: ["tasks", meeting.id] }),
        cache.invalidateQueries({ queryKey: ["task-suggestions", meeting.id] }),
        cache.invalidateQueries({ queryKey: ["analysis-status", meeting.id] }),
        cache.invalidateQueries({ queryKey: ["task-stats"] }),
      ]);
      setOpen(false);
      triggerRef.current?.focus();
    },
  });

  const close = useCallback((restoreFocus = true) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    function placeMenu() {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) {
        return;
      }
      const triggerBounds = trigger.getBoundingClientRect();
      const menuBounds = menu.getBoundingClientRect();
      const left = Math.max(
        8,
        Math.min(triggerBounds.right - menuBounds.width, window.innerWidth - menuBounds.width - 8),
      );
      const below = window.innerHeight - triggerBounds.bottom;
      const top = below >= menuBounds.height + 8
        ? triggerBounds.bottom + 4
        : Math.max(8, triggerBounds.top - menuBounds.height - 4);
      setPosition({ top, left });
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (
        target instanceof Node &&
        !menuRef.current?.contains(target) &&
        !triggerRef.current?.contains(target)
      ) {
        close(false);
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    }

    placeMenu();
    const focusFrame = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
        ?.focus();
    });
    window.addEventListener("resize", placeMenu);
    window.addEventListener("scroll", placeMenu, true);
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleEscape);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.removeEventListener("resize", placeMenu);
      window.removeEventListener("scroll", placeMenu, true);
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [close, open]);

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"]:not([disabled])',
      ) ?? [],
    );
    if (!items.length) {
      return;
    }
    const current = items.indexOf(document.activeElement as HTMLElement);
    let next: number;
    if (event.key === "ArrowDown") {
      next = current < 0 ? 0 : (current + 1) % items.length;
    } else if (event.key === "ArrowUp") {
      next = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = items.length - 1;
    } else if (event.key === "Tab") {
      close();
      return;
    } else {
      return;
    }
    event.preventDefault();
    items[next]?.focus();
  }

  const isInterrupted = meeting.source === "microphone" &&
    meeting.status === "interrupted";
  const active = isMeetingActive(meeting.status);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="vox-meeting-more"
        aria-label={`Actions for ${meeting.title}`}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        <Ellipsis size={18} aria-hidden="true" />
      </button>
      {open && createPortal(
        <motion.div
          ref={menuRef}
          className="vox-meeting-action-menu"
          role="menu"
          aria-label={`${meeting.title} actions`}
          style={{ top: position.top, left: position.left }}
          initial={reduceMotion ? false : { opacity: 0, y: 4, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={reduceMotion ? { duration: 0 } : voxMotion.menu}
          onKeyDown={handleMenuKeyDown}
        >
          <Link
            to={`/meetings/${meeting.id}`}
            role="menuitem"
            onClick={() => close(false)}
          >
            <ExternalLink size={15} aria-hidden="true" />
            Open meeting
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              close();
              onRename();
            }}
          >
            <FilePenLine size={15} aria-hidden="true" />
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onTogglePin();
              close();
            }}
          >
            {pinned
              ? <PinOff size={15} aria-hidden="true" />
              : <Pin size={15} aria-hidden="true" />}
            {pinned ? "Unpin" : "Pin"}
          </button>
          {isInterrupted && (
            <>
              {meeting.can_resume && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    close();
                    onResume();
                  }}
                >
                  <Play size={15} aria-hidden="true" />
                  Resume recording
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                disabled={finishing}
                onClick={() => {
                  close(false);
                  onFinish();
                }}
              >
                <Check size={15} aria-hidden="true" />
                {finishing ? "Finishing…" : "Finish recording"}
              </button>
            </>
          )}
          {meeting.audio_available && (
            <a
              href={`/api/meetings/${meeting.id}/audio?download=true`}
              role="menuitem"
              target="_blank"
              rel="noreferrer"
              onClick={() => close(false)}
            >
              <Download size={15} aria-hidden="true" />
              Download audio
            </a>
          )}
          {meeting.can_analyze && (
            <button
              type="button"
              role="menuitem"
              disabled={analysis.isPending}
              onClick={() => analysis.mutate()}
            >
              <Sparkles size={15} aria-hidden="true" />
              {analysis.isPending
                ? "Generating insights…"
                : analysis.error
                  ? "Retry insights"
                  : meeting.has_insights
                    ? "Regenerate insights"
                    : "Generate insights"}
            </button>
          )}
          {!active && (
            <button
              type="button"
              role="menuitem"
              className="is-destructive"
              onClick={() => {
                close();
                onDelete();
              }}
            >
              <Trash2 size={15} aria-hidden="true" />
              Delete meeting
            </button>
          )}
          {analysis.error && (
            <div role="presentation">
              <p className="vox-action-menu-error" role="alert">
                {analysis.error.message}
              </p>
            </div>
          )}
        </motion.div>,
        document.body,
      )}
    </>
  );
}
