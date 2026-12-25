import json
import subprocess
from math import isfinite
from pathlib import Path
from typing import Any

from app.config import settings
from app.schemas.audio import AudioMetadata, StoredAudio


class InvalidAudioError(Exception):
    pass


class AudioInspectionError(Exception):
    pass


class AudioDurationError(Exception):
    pass


# Extract audio metadata using FFprobe without decoding the entire file.
def probe_audio(file_path: Path) -> dict[str, Any]:
    command = [
        "ffprobe",
        "-v",
        "error",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mp3,wav,mov,matroska,webm",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_name,sample_rate,channels:format=format_name,duration",
        "-of",
        "json",
        str(file_path),
    ]

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            check=True,
            timeout=settings.request_timeout_seconds,
        )

        return json.loads(result.stdout)

    except subprocess.CalledProcessError as error:
        raise InvalidAudioError("Invalid or unreadable audio file") from error

    except FileNotFoundError as error:
        raise AudioInspectionError("FFprobe is not installed or unavailable") from error

    except subprocess.TimeoutExpired as error:
        raise AudioInspectionError("Audio inspection timed out") from error

    except json.JSONDecodeError as error:
        raise AudioInspectionError("Unable to parse FFprobe output") from error


FORMAT_MAPPING = {
    ".mp3": "mp3",
    ".wav": "wav",
    ".m4a": "m4a",
    ".webm": "webm",
}


# Validate audio format and metadata before performing
# the more expensive decoding operation.
def inspect_audio(audio: StoredAudio) -> AudioMetadata:
    data = probe_audio(audio.file_path)

    streams = data.get("streams", [])

    if not streams:
        raise InvalidAudioError("No audio stream found")

    stream = streams[0]

    format_info = data.get("format", {})

    extension = audio.file_path.suffix.lower()

    expected_format = FORMAT_MAPPING.get(extension)

    detected_formats = format_info.get("format_name", "").split(",")

    if expected_format is None or expected_format not in detected_formats:
        raise InvalidAudioError("File contents do not match the expected audio format")

    try:
        codec = stream["codec_name"]
        sample_rate = int(stream["sample_rate"])
        channels = int(stream["channels"])

        duration = format_info.get("duration")

        if duration not in (None, "N/A"):
            duration = float(duration)
        else:
            duration = None

    except (KeyError, ValueError, TypeError) as error:
        raise InvalidAudioError("Invalid audio metadata") from error

    if sample_rate <= 0 or channels <= 0:
        raise InvalidAudioError("Invalid audio stream properties")

    if duration is not None:
        if not isfinite(duration) or duration <= 0:
            raise InvalidAudioError("Invalid audio duration")

        max_duration = settings.max_audio_duration_minutes * 60

        if duration > max_duration:
            raise AudioDurationError("Audio exceeds maximum allowed duration")
        duration = validate_decoding(audio.file_path)

    return AudioMetadata(
        id=audio.id,
        original_filename=audio.original_filename,
        format=expected_format,
        codec=codec,
        size_bytes=audio.size_bytes,
        duration_seconds=duration,
        sample_rate=sample_rate,
        channels=channels,
    )


# Decode audio using FFmpeg to detect corruption and measure duration,
# including recordings with missing duration metadata.
def validate_decoding(file_path: Path) -> float:
    max_duration = settings.max_audio_duration_minutes * 60

    command = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-xerror",
        "-protocol_whitelist",
        "file",
        "-format_whitelist",
        "mp3,wav,mov,matroska,webm",
        "-i",
        str(file_path),
        "-map",
        "0:a:0",
        "-t",
        str(max_duration + 1),
        "-progress",
        "pipe:1",
        "-f",
        "null",
        "-",
    ]

    try:
        result = subprocess.run(
            command,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            check=True,
            timeout=settings.request_timeout_seconds,
        )

    except subprocess.CalledProcessError as error:
        raise InvalidAudioError("Audio is corrupted or cannot be decoded") from error

    except FileNotFoundError as error:
        raise AudioInspectionError("FFmpeg is not installed or unavailable") from error

    except subprocess.TimeoutExpired as error:
        raise AudioInspectionError("Audio decoding timed out") from error

    for line in reversed(result.stdout.splitlines()):
        if line.startswith("out_time_us="):
            try:
                duration = int(line.split("=", 1)[1]) / 1_000_000
            except ValueError as error:
                raise InvalidAudioError("Invalid decoded audio duration") from error

            if duration <= 0:
                raise InvalidAudioError("Audio contains no decodable duration")

            if duration > max_duration:
                raise AudioDurationError("Audio exceeds maximum allowed duration")

            return duration

    raise InvalidAudioError("Unable to determine audio duration")
