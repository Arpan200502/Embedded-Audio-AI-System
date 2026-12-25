from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, Transcript
from app.schemas.transcript import Result, Segment
from app.services import assemblyai

router = APIRouter(
    prefix="/meetings",
    tags=["Transcription"],
)


# Submit a recording for transcription.
@router.post("/{meeting_id}/transcribe")
def transcribe(
    meeting_id: UUID,
    refresh_words: bool = False,
) -> Result:

    with Session(database.engine, expire_on_commit=False) as db:
        meeting = db.get(Meeting, meeting_id)

        if not meeting or not meeting.storage_key:
            raise HTTPException(404, "Recording unavailable")

        row = db.get(Transcript, meeting_id)

        # Reuse previously processed transcripts.
        if row and row.result:
            saved = Result.model_validate_json(row.result)

            # Persist segment IDs for older transcript records.
            if any("id" not in segment.model_fields_set for segment in saved.segments):
                row.result = saved.model_dump_json()
                db.commit()

            # Retrieve missing word-level metadata without
            # submitting another transcription job.
            if refresh_words and row.provider_id and saved.status == "completed":
                if not settings.assemblyai_api_key:
                    raise HTTPException(503, "Configure ASSEMBLYAI_API_KEY")

                db.commit()

                try:
                    raw = assemblyai.fetch(row.provider_id)

                    fresh = [
                        Segment.model_validate(segment)
                        for segment in raw.get("utterances") or []
                    ]

                except (httpx.HTTPError, ValueError) as error:
                    raise HTTPException(
                        502, "Could not retrieve word details"
                    ) from error

                by_time = {
                    (segment.start, segment.end, segment.text): segment
                    for segment in fresh
                }

                for segment in saved.segments:
                    match = by_time.get((segment.start, segment.end, segment.text))

                    if match and match.words and not segment.words:
                        segment.words = match.words
                        segment.confidence = match.confidence

                row.result = saved.model_dump_json()
                db.commit()

            return saved

        if not settings.assemblyai_api_key:
            raise HTTPException(503, "Configure ASSEMBLYAI_API_KEY")

        # Prevent duplicate submissions when the previous
        # submission has an uncertain outcome.
        if row and not row.provider_id:
            raise HTTPException(409, "Submission pending or unconfirmed")

        try:
            if row is None:
                path = settings.upload_dir / meeting.storage_key

                if not path.is_file():
                    raise HTTPException(404, "Recording file missing")

                # Reserve the meeting before submitting to AssemblyAI.
                row = Transcript(meeting_id=meeting_id)

                db.add(row)
                db.commit()

                row.provider_id = assemblyai.submit(path)

                meeting.status = "transcribing"

                db.commit()

                return Result(status="queued")

            # A transcription job already exists.
            return Result(status="processing")

        except IntegrityError as error:
            raise HTTPException(409, "Meeting already claimed") from error

        except (httpx.HTTPError, KeyError, ValueError) as error:
            raise HTTPException(502, "Transcription request failed") from error


# Retrieve transcription progress or the completed transcript.
@router.get("/{meeting_id}/transcript")
def get_transcript(meeting_id: UUID) -> Result:

    with Session(database.engine) as db:
        row = db.get(Transcript, meeting_id)

        if not row:
            raise HTTPException(404, "Transcription has not started")

        # Return cached results without consuming API requests.
        if row.result:
            return Result.model_validate_json(row.result)

        job_id = row.provider_id

    # The database session is closed before external API calls.
    if not job_id:
        raise HTTPException(409, "Submission pending or unconfirmed")

    if not settings.assemblyai_api_key:
        raise HTTPException(503, "Configure ASSEMBLYAI_API_KEY")

    try:
        data = assemblyai.fetch(job_id)

        status = data["status"]

        if status in ("queued", "processing"):
            return Result(status=status)

        if status == "completed":
            result = Result(
                status="completed",
                text=data.get("text") or "",
                segments=data.get("utterances") or [],
            )

        elif status == "error":
            result = Result(status="failed")

        else:
            raise HTTPException(502, "Unexpected provider status")

    except httpx.HTTPStatusError as error:
        code = error.response.status_code

        # Forward retry instructions for temporary provider failures.
        if code == 429 or code >= 500:
            delay = error.response.headers.get("Retry-After", "3")

            raise HTTPException(
                status_code=429 if code == 429 else 503,
                detail="Transcription temporarily unavailable",
                headers={"Retry-After": delay},
            ) from error

        raise HTTPException(502, "Provider rejected status request") from error

    except httpx.RequestError as error:
        raise HTTPException(503, "Provider unreachable") from error

    except (KeyError, TypeError, ValueError) as error:
        raise HTTPException(502, "Invalid provider response") from error

    # Persist the result only if another request has not
    # already completed the same transcription.
    with Session(database.engine) as db, db.begin():
        changed = (
            db.query(Transcript)
            .filter_by(
                meeting_id=meeting_id,
                provider_id=job_id,
                result=None,
            )
            .update({"result": result.model_dump_json()})
        )

        if not changed:
            current = db.get(Transcript, meeting_id)

            if current and current.result:
                return Result.model_validate_json(current.result)

            raise HTTPException(409, "Job changed during polling")

        meeting = db.get(Meeting, meeting_id)

        if not meeting:
            raise HTTPException(404, "Meeting not found")

        meeting.status = "transcribed" if status == "completed" else "failed"

    return result
