from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, Transcript
from app.services import assemblyai


router = APIRouter(
    prefix="/meetings",
    tags=["Transcription"],
)

class Segment(BaseModel):
    speaker: str | None = None
    start: int
    end: int
    text: str

class Result(BaseModel):
    status: str
    text: str = ""
    segments: list[Segment] = Field(default_factory=list)

@router.post("/{meeting_id}/transcribe")
def transcribe(meeting_id: UUID) -> Result:

    with Session(database.engine, expire_on_commit=False) as db:

        meeting = db.get(Meeting, meeting_id)

        if not meeting or not meeting.storage_key:
            raise HTTPException(404, "Recording unavailable")

        row = db.get(Transcript, meeting_id)

        # Return previously processed results without another API call.
        if row and row.result:
            return Result.model_validate_json(row.result)

        if not settings.assemblyai_api_key:
            raise HTTPException(503, "Configure ASSEMBLYAI_API_KEY")

        if row and not row.provider_id:
            raise HTTPException(
                409, "Submission pending or unconfirmed"
            )

        try:
            # First request creates the transcription job.
            if row is None:
                path = settings.upload_dir / meeting.storage_key

                if not path.is_file():
                    raise HTTPException(404, "Recording file missing")

                row = Transcript(meeting_id=meeting_id)

                db.add(row)
                db.commit()

                row.provider_id = assemblyai.submit(path)

                meeting.status = "transcribing"

                db.commit()

                return Result(status="queued")

            # Subsequent requests check the existing job.
            db.commit()

            data = assemblyai.fetch(row.provider_id)

            status = data["status"]

            if status in ("queued", "processing"):
                return Result(status=status)

            if status == "error":
                meeting.status = "failed"
                result = Result(status="failed")

            elif status == "completed":
                result = Result(
                    status="completed",
                    text=data.get("text") or "",
                    segments=data.get("utterances") or [],
                )

                meeting.status = "transcribed"

            else:
                raise HTTPException(
                    502, "Unknown transcription status"
                )

            row.result = result.model_dump_json()

            db.commit()

            return result

        except IntegrityError as error:
            raise HTTPException(
                409, "Meeting already claimed"
            ) from error

        except (httpx.HTTPError, KeyError, ValueError) as error:
            raise HTTPException(
                502, "Transcription request failed"
            ) from error