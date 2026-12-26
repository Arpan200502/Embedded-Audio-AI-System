import { voxMotion } from "../../config/motion";
import type { ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  CircleAlert,
  CircleCheck,
  Info,
  TriangleAlert,
  X,
} from "lucide-react";
import { useAppearance } from "../../hooks/appearance";

export type NoticeTone = "info" | "warning" | "error" | "success";

type Props = {
  tone?: NoticeTone;
  title?: string;
  message: string;
  action?: ReactNode;
  onDismiss?: () => void;
};

const icons = {
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
  success: CircleCheck,
};

export default function RecordingNotice({
  tone = "info",
  title,
  message,
  action,
  onDismiss,
}: Props) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;
  const Icon = icons[tone];

  return (
    <motion.div
      className={`vox-rec-notice vox-rec-notice-${tone}`}
      role={tone === "error" ? "alert" : "status"}
      initial={reduceMotion ? false : { opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduceMotion ? undefined : { opacity: 0, y: -6 }}
      transition={reduceMotion ? { duration: 0 } : voxMotion.panel}
    >
      <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
      <div className="vox-rec-notice-copy">
        {title && <strong>{title}</strong>}
        <span>{message}</span>
      </div>
      {action && <div className="vox-rec-notice-action">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          className="vox-rec-notice-dismiss"
          onClick={onDismiss}
          aria-label="Dismiss message"
          title="Dismiss"
        >
          <X size={14} aria-hidden="true" />
        </button>
      )}
    </motion.div>
  );
}
