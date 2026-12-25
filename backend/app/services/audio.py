import hashlib
from pathlib import Path
from uuid import uuid4

from fastapi import UploadFile
from starlette.concurrency import run_in_threadpool

from app.config import settings
from app.schemas.audio import StoredAudio

ALLOWED_EXTENSIONS = {".mp3", ".wav", ".m4a", ".webm"}

CHUNK_SIZE = 1024 * 1024  # each chunk is 1 mb


# custom exceptions will help us know exactly what went wrong ,rather than generic errors.
class UnsupportedAudioFormatError(Exception):
    pass


class AudioTooLargeError(Exception):
    pass


class EmptyAudioError(Exception):
    pass


def validate_extension(filename: str) -> str:
    extension = Path(filename).suffix.lower()

    if extension not in ALLOWED_EXTENSIONS:
        raise UnsupportedAudioFormatError(f"Unsupported audio format: {extension}")

    return extension


def _save_audio(file: UploadFile) -> StoredAudio:
    filename = file.filename or ""

    extension = validate_extension(filename)

    audio_id = uuid4()

    settings.upload_dir.mkdir(parents=True, exist_ok=True)

    file_path = settings.upload_dir / f"{audio_id}{extension}"

    max_size = settings.max_upload_size_mb * 1024 * 1024

    total_size = 0

    hasher = hashlib.sha256()

    try:
        with file_path.open("xb") as output:
            while True:
                chunk = file.file.read(CHUNK_SIZE)

                if not chunk:
                    break

                total_size += len(chunk)

                if total_size > max_size:
                    raise AudioTooLargeError(
                        f"Audio exceeds {settings.max_upload_size_mb} MB"
                    )

                hasher.update(chunk)

                output.write(chunk)

            if total_size == 0:
                raise EmptyAudioError("Uploaded audio is empty")

        return StoredAudio(
            id=audio_id,
            original_filename=filename,
            file_path=file_path,
            size_bytes=total_size,
            file_hash=hasher.hexdigest(),
        )

    except FileExistsError:
        raise

    except Exception:
        file_path.unlink(missing_ok=True)
        raise


async def save_audio(file: UploadFile) -> StoredAudio:
    return await run_in_threadpool(_save_audio, file)
