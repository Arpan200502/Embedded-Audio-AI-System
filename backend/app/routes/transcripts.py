from datetime import UTC, datetime
from uuid import UUID

import httpx
from fastapi import APIRouter, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import (
    Meeting,
    SegmentEdit,
    SpeakerAlias,
    SpeakerName,
    Task,
    Transcript,
)
from app.schemas.corrections import Edit, Rename, Restore
from app.schemas.transcript import Result, Segment
from app.services import assemblyai
from app.services.live_transcript import read_live
from app.services.rate_limit import enforce

router = APIRouter(
    prefix="/meetings",
    tags=["Transcription"],
)


@router.post("/{meeting_id}/retry-transcription")
def retry_transcription(meeting_id: UUID) -> Result:
    enforce(str(meeting_id), "transcription_retry", settings.transcription_rate_limit)
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status in {"submitting", "transcribing", "processing", "queued", "submission_unknown"}:
            raise HTTPException(409, "Transcription is active or submission is uncertain")
        row = db.get(Transcript, meeting_id)
        if row and row.result:
            return Result.model_validate_json(row.result)
        if meeting.status not in {"failed", "uploaded"}:
            raise HTTPException(409, "Retry is not available in the current state")
        if row:
            db.delete(row)
            db.commit()
    return transcribe(meeting_id)


# Submit a recording for transcription.
@router.post("/{meeting_id}/transcribe")
def transcribe(
    meeting_id: UUID,
    refresh_words: bool = False,
) -> Result:
    enforce(str(meeting_id), "transcription", settings.transcription_rate_limit)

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

                except httpx.TimeoutException as error:
                    raise HTTPException(
                        504, "Transcription provider timed out"
                    ) from error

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
def raw_transcript(meeting_id: UUID) -> Result:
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

    except httpx.TimeoutException as error:
        raise HTTPException(504, "Transcription provider timed out") from error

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


@router.get("/{meeting_id}/transcript")
def get_transcript(meeting_id: UUID) -> Result:
    result = raw_transcript(meeting_id)

    if not result.segments:
        return result

    # Load all corrections using two queries.
    with Session(database.engine) as db:
        names = {
            row.label: row.name
            for row in db.scalars(select(SpeakerName).filter_by(meeting_id=meeting_id))
        }
        aliases = {
            row.source_label: row.target_label
            for row in db.scalars(select(SpeakerAlias).filter_by(meeting_id=meeting_id))
        }

        edits = {
            row.segment_id: row
            for row in db.scalars(select(SegmentEdit).filter_by(meeting_id=meeting_id))
        }

    changed = False

    for segment in result.segments:
        edit = edits.get(segment.id)

        segment.original_text = segment.text
        segment.original_speaker = segment.speaker
        if not segment.original_words:
            segment.original_words = [word.model_copy(deep=True) for word in segment.words]
        if segment.original_confidence is None:
            segment.original_confidence = segment.confidence

        if edit and edit.text and edit.text != segment.text:
            segment.text = edit.text

            # Original word confidence and alignment become
            # unreliable after manual text corrections.
            segment.words = []
            segment.confidence = None
            segment.mean_word_confidence = None
            segment.low_confidence_word_count = 0
            segment.review_recommended = False
            segment.edited = True

            changed = True

        # Apply individual speaker corrections before renaming.
        if edit and edit.speaker:
            segment.speaker = edit.speaker
            segment.edited = True

        # Retain the original label for future identity changes.
        segment.label = segment.speaker
        segment.confirmed = segment.speaker in names

        merged_target = aliases.get(segment.speaker)
        if merged_target:
            segment.label = segment.speaker
            segment.confirmed = merged_target in names
            segment.speaker = names.get(merged_target, merged_target)
        else:
            segment.confirmed = segment.speaker in names

        if not merged_target and segment.speaker:
            segment.speaker = names.get(
                segment.speaker,
                segment.speaker,
            )

        if not (edit and edit.text and edit.text != segment.original_text):
            available = [
                word.confidence
                for word in segment.words
                if word.confidence is not None
            ]
            if available:
                segment.mean_word_confidence = sum(available) / len(available)
                segment.low_confidence_word_count = sum(
                    1
                    for value in available
                    if value < settings.confidence_threshold
                )
                segment.review_recommended = (
                    segment.low_confidence_word_count > 0
                    or segment.mean_word_confidence < settings.confidence_threshold
                )

    if changed:
        result.text = " ".join(segment.text for segment in result.segments)

    return result


def editable(meeting_id: UUID) -> Result:
    result = raw_transcript(meeting_id)

    if result.status != "completed":
        raise HTTPException(
            409,
            "Finish transcription first",
        )

    return result


@router.put("/{meeting_id}/speakers")
def rename_speaker(
    meeting_id: UUID,
    data: Rename,
) -> Result:

    raw = editable(meeting_id)

    # Validate against original provider speaker labels.
    if not any(segment.speaker == data.label for segment in raw.segments):
        raise HTTPException(
            404,
            "Unknown original speaker label",
        )

    with Session(database.engine) as db, db.begin():
        db.merge(
            SpeakerName(
                meeting_id=meeting_id,
                **data.model_dump(),
            )
        )
        for task in db.scalars(
            select(Task).where(
                Task.meeting_id == meeting_id,
                Task.assignee_label == data.label,
            )
        ).all():
            task.assignee = data.name
            task.updated_at = datetime.now(UTC).isoformat()

    return get_transcript(meeting_id)


@router.patch("/{meeting_id}/segments/{segment_id}")
def correct_segment(
    meeting_id: UUID,
    segment_id: UUID,
    data: Edit,
) -> Result:

    raw = editable(meeting_id)

    if not any(segment.id == segment_id for segment in raw.segments):
        raise HTTPException(404, "Segment not found")

    if not data.model_fields_set:
        raise HTTPException(422, "Supply text or speaker")

    if data.speaker and not any(
        segment.speaker == data.speaker for segment in raw.segments
    ):
        raise HTTPException(
            422,
            "Use an original speaker label",
        )

    with Session(database.engine) as db, db.begin():
        row = db.get(
            SegmentEdit,
            (meeting_id, segment_id),
        )

        if row is None:
            row = SegmentEdit(
                meeting_id=meeting_id,
                segment_id=segment_id,
            )

            db.add(row)

        # Update only explicitly supplied fields.
        for key, value in data.model_dump(exclude_unset=True).items():
            setattr(row, key, value)

    return get_transcript(meeting_id)


@router.post("/{meeting_id}/segments/{segment_id}/restore")
def restore_segment(
    meeting_id: UUID,
    segment_id: UUID,
    data: Restore,
) -> Result:
    if not data.text and not data.speaker:
        raise HTTPException(422, "Choose text or speaker restoration")

    raw = editable(meeting_id)
    if not any(segment.id == segment_id for segment in raw.segments):
        raise HTTPException(404, "Segment not found")

    with Session(database.engine) as db, db.begin():
        row = db.get(SegmentEdit, (meeting_id, segment_id))
        if row is None:
            raise HTTPException(404, "Segment has no corrections")
        if data.text:
            row.text = None
        if data.speaker:
            row.speaker = None
        if row.text is None and row.speaker is None:
            db.delete(row)

    return get_transcript(meeting_id)
