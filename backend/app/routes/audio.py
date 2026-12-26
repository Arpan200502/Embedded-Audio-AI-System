from fastapi import APIRouter, HTTPException, UploadFile
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool

from app.database import save_meeting
from app.config import settings
from app.schemas.audio import AudioMetadata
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


@router.post("/upload", status_code=201)
async def upload_audio(file: UploadFile) -> AudioMetadata:
    enforce(file.filename or "anonymous", "upload", settings.upload_rate_limit)
    try:
        stored_audio = await save_audio(file)

        try:
            metadata = await run_in_threadpool(inspect_audio, stored_audio)

            await run_in_threadpool(save_meeting, stored_audio, metadata)

            return metadata

        except Exception:
            stored_audio.file_path.unlink(missing_ok=True)
            raise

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
