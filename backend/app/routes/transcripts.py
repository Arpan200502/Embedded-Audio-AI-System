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
from app.services.live_transcript import read_live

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
        # Reuse live transcription without another ASR request.
        if row is None and meeting.source == "microphone":
            return read_live(db, meeting)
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

        if row:
            return Result(status="processing")

        path = settings.upload_dir / meeting.storage_key

        if not path.is_file():
            raise HTTPException(404, "Recording file missing")

        # Reserve this meeting to prevent duplicate submissions.
        row = Transcript(meeting_id=meeting_id)

        db.add(row)
        meeting.status = "submitting"

        try:
            db.commit()

        except IntegrityError as error:
            db.rollback()

            raise HTTPException(409, "Submission already started") from error

        try:
            row.provider_id = assemblyai.submit(path)

        except assemblyai.SubmissionError as error:
            # Avoid duplicate jobs when acceptance is uncertain.
            if error.uncertain:
                meeting.status = "submission_unknown"

                db.commit()

                raise HTTPException(
                    409,
                    "Check provider job before retrying",
                ) from error

            # Release reservation after a confirmed failure.
            db.delete(row)
            meeting.status = "uploaded"

            db.commit()

            if error.retry_after is not None:
                raise HTTPException(
                    status_code=429,
                    detail="Transcription rate limit reached",
                    headers={"Retry-After": error.retry_after},
                ) from error

            raise HTTPException(
                502,
                "Submission failed. Recording retained.",
            ) from error

        meeting.status = "transcribing"

        db.commit()

        return Result(status="queued")


# Retrieve transcription progress or the completed transcript.
@router.get("/{meeting_id}/transcript")
def get_transcript(meeting_id: UUID) -> Result:
    with Session(database.engine) as db:
        row = db.get(Transcript, meeting_id)

        if row is None:
            meeting = db.get(Meeting, meeting_id)

            if meeting and meeting.source == "microphone":
                return read_live(db, meeting)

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
