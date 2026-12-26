import { useEffect, useState } from "react";
import { FileAudio, X } from "lucide-react";

import { formatDuration, formatFileSize } from "../../utils/format";
import { getAudioExtension } from "../../utils/audioValidation";
import { IconButton } from "../ui/UI";

type AudioFilePreviewProps = {
  file: File;
  onRemove?: () => void;
  removable?: boolean;
};

export default function AudioFilePreview({
  file,
  onRemove,
  removable = true,
}: AudioFilePreviewProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [duration, setDuration] = useState<number | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    setPreviewFailed(false);
    setDuration(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const extension =
    getAudioExtension(file.name) || file.type.split("/")[1] || "audio";

  return (
    <div className="vox-upload-file-card">
      <div className="vox-upload-file-head">
        <span className="vox-upload-file-icon" aria-hidden="true">
          <FileAudio size={20} strokeWidth={1.7} />
        </span>
        <div className="vox-upload-file-details">
          <p className="vox-upload-file-name" title={file.name}>
            {file.name}
          </p>
          <p className="vox-upload-file-meta">
            <span>{extension.toUpperCase()}</span>
            <span aria-hidden="true">·</span>
            <span>{formatFileSize(file.size)}</span>
            {duration !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{formatDuration(duration)}</span>
              </>
            )}
          </p>
        </div>
        {removable && onRemove && (
          <IconButton label="Remove selected file" onClick={onRemove}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        )}
      </div>

      <div className="vox-upload-preview">
        {previewFailed ? (
          <p className="vox-upload-preview-unavailable">
            Preview unavailable for this format. You can still upload the file
            for processing.
          </p>
        ) : previewUrl ? (
          <audio
            controls
            preload="metadata"
            src={previewUrl}
            aria-label={`Preview ${file.name}`}
            onLoadedMetadata={(event) => {
              const nextDuration = event.currentTarget.duration;
              if (Number.isFinite(nextDuration)) {
                setDuration(nextDuration);
              }
            }}
            onError={() => setPreviewFailed(true)}
          />
        ) : (
          <p className="vox-upload-preview-unavailable">
            Preparing preview…
          </p>
        )}
      </div>
    </div>
  );
}
