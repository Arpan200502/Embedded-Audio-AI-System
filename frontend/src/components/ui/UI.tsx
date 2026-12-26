import { voxMotion } from "../../config/motion";
import type {
  InputHTMLAttributes,
  Ref,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";
import { LoaderCircle } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { HTMLMotionProps } from "motion/react";
import { useAppearance } from "../../hooks/appearance";

type ButtonProps = HTMLMotionProps<"button"> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "record";
  size?: "small" | "medium" | "large";
};

export function Button({
  variant = "secondary",
  size = "medium",
  className = "",
  children,
  disabled,
  ...props
}: ButtonProps) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  return (
    <motion.button
      type="button"
      whileHover={disabled || reduceMotion ? undefined : { y: -1 }}
      whileTap={disabled || reduceMotion ? undefined : { scale: 0.98 }}
      transition={reduceMotion ? { duration: 0 } : voxMotion.press}
      disabled={disabled}
      className={`vox-button vox-button-${variant} vox-button-${size} ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

type IconButtonProps = HTMLMotionProps<"button"> & {
  label: string;
};

export function IconButton({
  label,
  className = "",
  children,
  ...props
}: IconButtonProps) {
  const systemReduceMotion = useReducedMotion();
  const { preferences } = useAppearance();
  const reduceMotion = systemReduceMotion || preferences.reduceMotion;

  return (
    <motion.button
      type="button"
      whileTap={reduceMotion ? undefined : { scale: 0.97 }}
      transition={reduceMotion ? { duration: 0 } : voxMotion.press}
      aria-label={label}
      title={label}
      className={`vox-icon-button ${className}`}
      {...props}
    >
      {children}
    </motion.button>
  );
}

export function TextInput(
  props: InputHTMLAttributes<HTMLInputElement>
) {
  return <input className="vox-input" {...props} />;
}

export function TextArea(
  props: TextareaHTMLAttributes<HTMLTextAreaElement>
) {
  return <textarea className="vox-input vox-textarea" {...props} />;
}

export function SearchInput(
  {
    inputRef,
    ...props
  }: InputHTMLAttributes<HTMLInputElement> & {
    inputRef?: Ref<HTMLInputElement>;
  }
) {
  return <input ref={inputRef} type="search" className="vox-search-input" {...props} />;
}

export function Surface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`vox-reading-surface ${className}`}>{children}</div>;
}

export function LoadingSpinner({
  label = "Loading",
}: {
  label?: string;
}) {
  return (
    <span className="vox-loading" role="status">
      <LoaderCircle size={17} className="vox-spin" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

export function Skeleton({
  className = "",
}: {
  className?: string;
}) {
  return <div className={`vox-skeleton ${className}`} aria-hidden="true" />;
}

export function EmptyState({
  icon,
  title,
  description,
}: {
  icon: ReactNode;
  title: string;
  description: string;
}) {
  return (
    <Surface className="vox-empty-state">
      <div className="vox-empty-icon" aria-hidden="true">{icon}</div>
      <p className="vox-empty-title">{title}</p>
      <p className="vox-empty-description">{description}</p>
    </Surface>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <Surface className="vox-error-state" >
      <p role="alert">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="small" onClick={onRetry}>
          Try again
        </Button>
      )}
    </Surface>
  );
}
