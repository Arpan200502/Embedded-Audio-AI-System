from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, UploadFile
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app import database
from app.database import UploadReceipt, save_meeting
from app.config import settings
from app.schemas.audio import AudioMetadata, StoredAudio
from app.services.audio import (
    AudioTooLargeError,
    EmptyAudioError,
    UnsupportedAudioFormatError,
    save_audio,
)
from app.services.inspection import (
    AudioDurationError,
    AudioInspectionError,
    InvalidAudioError,
    inspect_audio,
)
from app.services.rate_limit import enforce

router = APIRouter(
    prefix="/audio",
    tags=["Audio"],
)


def replay_upload(key: UUID, audio: StoredAudio) -> AudioMetadata | None:
    with Session(database.engine) as db:
        receipt = db.get(UploadReceipt, key)
        if receipt is None:
            return None
        if receipt.meeting_id is None or receipt.response_json is None:
            raise HTTPException(410, "This upload was deleted. Select the file again to start a new upload.")
        original = AudioMetadata.model_validate_json(receipt.response_json)
        if (
            receipt.file_hash != audio.file_hash
            or original.original_filename != audio.original_filename
            or original.size_bytes != audio.size_bytes
        ):
            raise HTTPException(409, "This upload key was already used for a different file.")
        return original


def finalize_upload(audio: StoredAudio, key: UUID | None) -> AudioMetadata:
    committed = False
    try:
        if key is not None:
            previous = replay_upload(key, audio)
            if previous is not None:
                return previous
        metadata = inspect_audio(audio)
        try:
            save_meeting(audio, metadata, key)
        except IntegrityError:
            # A concurrent request may have committed after the initial lookup.
            if key is not None:
                previous = replay_upload(key, audio)
                if previous is not None:
                    return previous
            raise
        committed = True
        return metadata
    finally:
        # Each attempt owns a fresh storage UUID. Never remove the winner's file.
        if not committed:
            audio.file_path.unlink(missing_ok=True)


@router.post("/upload", status_code=201)
async def upload_audio(
    file: UploadFile,
    idempotency_key: Annotated[UUID | None, Header(alias="Idempotency-Key")] = None,
) -> AudioMetadata:
    enforce(file.filename or "anonymous", "upload", settings.upload_rate_limit)
    try:
        stored_audio = await save_audio(file)

        return await run_in_threadpool(finalize_upload, stored_audio, idempotency_key)

    except UnsupportedAudioFormatError as error:
        raise HTTPException(
            status_code=415,
            detail=str(error),
        ) from error

    except EmptyAudioError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error),
        ) from error

    except (AudioTooLargeError, AudioDurationError) as error:
        raise HTTPException(
            status_code=413,
            detail=str(error),
        ) from error

    except InvalidAudioError as error:
        raise HTTPException(
            status_code=422,
            detail=str(error),
        ) from error

    except AudioInspectionError as error:
        raise HTTPException(
            status_code=503,
            detail="Audio inspection service unavailable",
        ) from error

    except OSError as error:
        raise HTTPException(
            status_code=500,
            detail="Unable to access audio storage",
        ) from error

    except SQLAlchemyError as error:
        raise HTTPException(
            status_code=500,
            detail="Unable to save meeting",
        ) from error
