import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "./UI";

type DialogProps = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  role?: "dialog" | "alertdialog";
  hideClose?: boolean;
  className?: string;
};

export function Dialog({
  open,
  title,
  onClose,
  children,
  role = "dialog",
  hideClose = false,
  className = "",
}: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) {
      return;
    }

    if (open && !element.open) {
      element.showModal();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={`vox-dialog ${className}`.trim()}
      role={role}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="vox-dialog-header">
        <h2>{title}</h2>
        {!hideClose && (
          <IconButton label="Close" onClick={onClose}>
            <X size={17} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      {children}
    </dialog>
  );
}
