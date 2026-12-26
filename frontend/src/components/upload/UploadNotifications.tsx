import { useEffect } from "react";
import { CheckCircle2, X } from "lucide-react";

import { useAudioUpload } from "../../hooks/useAudioUpload";
import type { UploadNotification } from "../../hooks/useAudioUpload";

function NotificationCard({ item }: { item: UploadNotification }) {
  const { dismissNotification, openBackgroundDialog } = useAudioUpload();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      dismissNotification(item.id);
    }, 12_000);
    return () => window.clearTimeout(timer);
  }, [dismissNotification, item.id]);

  return (
    <div className="vox-upload-toast">
      <span className="vox-upload-toast-icon" aria-hidden="true">
        <CheckCircle2 size={20} />
      </span>
      <div className="vox-upload-toast-copy">
        <p className="vox-upload-toast-eyebrow">Transcript ready</p>
        <p className="vox-upload-toast-title" title={item.title ?? undefined}>
          {item.title ?? "Your recording"}
        </p>
        <p className="vox-upload-toast-description">
          Your transcript is ready to view.
        </p>
        <button
          type="button"
          className="vox-upload-toast-action"
          onClick={() => {
            dismissNotification(item.id);
            openBackgroundDialog();
          }}
        >
          View transcript
        </button>
      </div>
      <button
        type="button"
        className="vox-upload-toast-close"
        aria-label="Dismiss notification"
        onClick={() => dismissNotification(item.id)}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </div>
  );
}

export default function UploadNotifications() {
  const { notifications } = useAudioUpload();

  if (notifications.length === 0) {
    return null;
  }

  return (
    <div
      className="vox-upload-notifications"
      aria-live="polite"
      aria-label="Upload notifications"
    >
      {notifications.map((item) => (
        <NotificationCard key={item.id} item={item} />
      ))}
    </div>
  );
}
