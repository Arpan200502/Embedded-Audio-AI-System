import { formatFileSize } from "./format";

export const DEFAULT_AUDIO_FORMATS = ["mp3", "wav", "m4a", "webm"] as const;

export type AudioValidationConfig = {
  supportedFormats: readonly string[];
  maxUploadSizeMb: number | null;
};

export type AudioValidationIssueCode =
  | "multiple_files"
  | "missing_filename"
  | "empty_file"
  | "unsupported_format"
  | "too_large";

export type AudioValidationIssue = {
  code: AudioValidationIssueCode;
  message: string;
};

export type AudioValidationResult = {
  file: File | null;
  extension: string | null;
  issue: AudioValidationIssue | null;
};

export function normalizeSupportedFormats(
  formats: readonly string[] | null | undefined,
): string[] {
  const normalized = (formats ?? [])
    .map((format) => format.trim().replace(/^\./, "").toLowerCase())
    .filter(Boolean);
  return normalized.length > 0
    ? Array.from(new Set(normalized))
    : [...DEFAULT_AUDIO_FORMATS];
}

export function getAudioAcceptAttribute(
  formats: readonly string[] | null | undefined,
): string {
  return normalizeSupportedFormats(formats)
    .map((format) => `.${format}`)
    .join(",");
}

export function getAudioExtension(filename: string): string {
  const name = filename.trim();
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) {
    return "";
  }
  return name.slice(dot + 1).toLowerCase();
}

export function formatSupportedFormats(
  formats: readonly string[] | null | undefined,
): string {
  const labels = normalizeSupportedFormats(formats).map((format) =>
    format.toUpperCase(),
  );
  if (labels.length === 1) {
    return labels[0];
  }
  if (labels.length === 2) {
    return `${labels[0]} or ${labels[1]}`;
  }
  return `${labels.slice(0, -1).join(", ")} or ${labels[labels.length - 1]}`;
}

export function unsupportedFormatMessage(
  formats: readonly string[] | null | undefined,
): string {
  return `Choose an ${formatSupportedFormats(formats)} file.`;
}

export function validateAudioSelection(
  files: readonly File[],
  config: AudioValidationConfig,
): AudioValidationResult {
  if (files.length > 1) {
    return {
      file: null,
      extension: null,
      issue: {
        code: "multiple_files",
        message: `Upload one audio file at a time. You selected ${files.length} files.`,
      },
    };
  }

  const file = files[0];
  if (!file) {
    return { file: null, extension: null, issue: null };
  }

  if (!file.name || !file.name.trim()) {
    return {
      file: null,
      extension: null,
      issue: {
        code: "missing_filename",
        message: "This file has no name and cannot be uploaded.",
      },
    };
  }

  const formats = normalizeSupportedFormats(config.supportedFormats);
  const extension = getAudioExtension(file.name);
  if (!extension || !formats.includes(extension)) {
    return {
      file: null,
      extension: null,
      issue: {
        code: "unsupported_format",
        message: unsupportedFormatMessage(formats),
      },
    };
  }

  if (file.size === 0) {
    return {
      file: null,
      extension,
      issue: {
        code: "empty_file",
        message: "This audio file is empty.",
      },
    };
  }

  // Only enforce a client-side size limit when the backend reports one.
  if (
    config.maxUploadSizeMb !== null &&
    Number.isFinite(config.maxUploadSizeMb) &&
    config.maxUploadSizeMb > 0
  ) {
    const maxBytes = config.maxUploadSizeMb * 1024 * 1024;
    if (file.size > maxBytes) {
      return {
        file: null,
        extension,
        issue: {
          code: "too_large",
          message: `This file is ${formatFileSize(file.size)}. The upload limit is ${config.maxUploadSizeMb} MB.`,
        },
      };
    }
  }

  return { file, extension, issue: null };
}
