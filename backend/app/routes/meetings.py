from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import (
    AnalysisStamp,
    AnalysisStatus,
    LiveTurn,
    Meeting,
    MeetingAnalysis,
    RecordingSession,
    SegmentEdit,
    SpeakerAlias,
    SpeakerName,
    SpeakerSuggestionDismissal,
    Task,
    TaskInitialization,
    TaskSuggestion,
    Transcript,
    UploadReceipt,
)
from app.services.consolidation import consolidate, needs_consolidation

router = APIRouter(
    prefix="/meetings",
    tags=["Meetings"],
)
AUDIO_TYPES = {
    ".mp3": "audio/mpeg",
    ".wav": "audio/wav",
    ".m4a": "audio/mp4",
    ".webm": "audio/webm",
}


def safe_audio_filename(title: str, suffix: str) -> str:
    name = "".join(
        char if char.isalnum() or char in " -_" else "_"
        for char in title
    ).strip(" .")
    return f"{name or 'meeting'}{suffix.lower()}"


class MeetingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    source: str
    status: str
    created_at: datetime
    duration_seconds: float | None
    updated_at: datetime | None = None
    has_transcript: bool = False
    has_insights: bool = False
    insights_stale: bool = False
    speaker_count: int = 0
    task_count: int = 0
    completed_task_count: int = 0
    pending_task_count: int = 0
    audio_available: bool = False
    can_resume: bool = False
    can_analyze: bool = False
    title_source: str = "upload"


class MeetingTitlePatch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    title: str = Field(min_length=1, max_length=150)


@router.get("")
def list_meetings(
    search: str | None = None,
    source: str | None = None,
    status: str | None = None,
    sort: str = "newest",
    limit: int = 100,
    offset: int = 0,
) -> list[MeetingResponse]:
    if limit < 1 or limit > 500:
        raise HTTPException(422, "Limit must be between 1 and 500")
    if offset < 0:
        raise HTTPException(422, "Offset must not be negative")

    query = select(Meeting)
    if source:
        query = query.where(Meeting.source == source)
    if status:
        query = query.where(Meeting.status == status)
    if search:
        term = f"%{search.strip()}%"
        query = query.where(
            Meeting.title.like(term)
            | Meeting.id.in_(
                select(Transcript.meeting_id).where(
                    Transcript.result.is_not(None),
                    Transcript.result.like(term),
                )
            )
        )

    order = {
        "newest": Meeting.created_at.desc(),
        "oldest": Meeting.created_at.asc(),
        "duration_asc": Meeting.duration_seconds.asc(),
        "duration_desc": Meeting.duration_seconds.desc(),
        "title": Meeting.title.asc(),
    }
    if sort not in order:
        raise HTTPException(422, "Invalid sort")
    query = query.order_by(order[sort]).offset(offset).limit(limit)

    with Session(database.engine) as db:
        meetings = db.scalars(query).all()
        ids = [meeting.id for meeting in meetings]
        if not ids:
            return []

        session_rows = db.execute(
            select(RecordingSession.meeting_id, RecordingSession.storage_key).where(
                RecordingSession.meeting_id.in_(ids),
            )
        ).all()
        session_keys: dict[UUID, set[str]] = {}
        for meeting_id, storage_key in session_rows:
            session_keys.setdefault(meeting_id, set()).add(storage_key)

        task_rows = db.execute(
            select(Task.meeting_id, Task.completed, func.count(Task.id))
            .where(Task.meeting_id.in_(ids))
            .group_by(Task.meeting_id, Task.completed)
        ).all()
        task_counts: dict[UUID, list[int]] = {
            meeting_id: [0, 0] for meeting_id in ids
        }
        for meeting_id, completed, count in task_rows:
            task_counts[meeting_id][0] += count
            if completed:
                task_counts[meeting_id][1] += count

        transcripts = set(db.scalars(
            select(Transcript.meeting_id).where(
                Transcript.meeting_id.in_(ids),
                Transcript.result.is_not(None),
            )
        ).all())
        live_ids = set(db.scalars(
            select(LiveTurn.meeting_id).where(LiveTurn.meeting_id.in_(ids))
        ).all())
        analyses = set(db.scalars(
            select(MeetingAnalysis.meeting_id).where(
                MeetingAnalysis.meeting_id.in_(ids)
            )
        ).all())
        stamps = set(db.scalars(
            select(AnalysisStamp.meeting_id).where(
                AnalysisStamp.meeting_id.in_(ids)
            )
        ).all())
        speaker_counts = dict(db.execute(
            select(SpeakerName.meeting_id, func.count(func.distinct(SpeakerName.label)))
            .where(SpeakerName.meeting_id.in_(ids))
            .group_by(SpeakerName.meeting_id)
        ).all())

        results = []
        root = settings.upload_dir.resolve()
        for meeting in meetings:
            counts = task_counts.get(meeting.id, [0, 0])
            has_transcript = meeting.id in transcripts or meeting.id in live_ids
            key = meeting.storage_key
            available = False
            if key:
                path = (root / key).resolve()
                available = path.is_relative_to(root) and path.is_file()
            if needs_consolidation(meeting, session_keys.get(meeting.id, set())):
                available = False
            results.append(MeetingResponse(
                id=meeting.id,
                title=meeting.title,
                source=meeting.source,
                status=meeting.status,
                created_at=datetime.fromisoformat(meeting.created_at),
                duration_seconds=meeting.duration_seconds,
                updated_at=datetime.fromisoformat(meeting.updated_at) if getattr(meeting, "updated_at", None) else None,
                has_transcript=has_transcript,
                has_insights=meeting.id in analyses,
                insights_stale=meeting.id in analyses and meeting.id not in stamps,
                speaker_count=speaker_counts.get(meeting.id, 0),
                task_count=counts[0],
                completed_task_count=counts[1],
                pending_task_count=counts[0] - counts[1],
                audio_available=available,
                can_resume=meeting.status == "interrupted",
                can_analyze=meeting.status in {"recorded", "transcribed"} and has_transcript,
                title_source=meeting.title_source or "upload",
            ))
        return results


@router.get("/{meeting_id}")
def get_meeting(meeting_id: UUID) -> MeetingResponse:
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if meeting is None:
            raise HTTPException(
                status_code=404,
                detail="Meeting not found",
            )
        transcript = db.get(Transcript, meeting_id)
        has_transcript = transcript is not None and (
            transcript.result is not None or db.scalar(
                select(func.count()).select_from(LiveTurn).where(LiveTurn.meeting_id == meeting_id)
            ) > 0
        )
        analysis = db.get(MeetingAnalysis, meeting_id)
        stamp = db.get(AnalysisStamp, meeting_id)
        tasks = db.execute(
            select(Task.completed, func.count(Task.id))
            .where(Task.meeting_id == meeting_id)
            .group_by(Task.completed)
        ).all()
        task_count = sum(count for _, count in tasks)
        completed_count = sum(count for completed, count in tasks if completed)
        speaker_count = db.scalar(
            select(func.count(func.distinct(SpeakerName.label)))
            .where(SpeakerName.meeting_id == meeting_id)
        ) or 0
        key = meeting.storage_key
        session_keys = set(db.scalars(
            select(RecordingSession.storage_key).where(
                RecordingSession.meeting_id == meeting_id,
            )
        ).all())
        available = False
        if key:
            root = settings.upload_dir.resolve()
            path = (root / key).resolve()
            available = path.is_relative_to(root) and path.is_file()
        if needs_consolidation(meeting, session_keys):
            available = False

        return MeetingResponse(
            id=meeting.id,
            title=meeting.title,
            source=meeting.source,
            status=meeting.status,
            created_at=datetime.fromisoformat(meeting.created_at),
            duration_seconds=meeting.duration_seconds,
            updated_at=datetime.fromisoformat(meeting.updated_at) if meeting.updated_at else None,
            has_transcript=has_transcript,
            has_insights=analysis is not None,
            insights_stale=stamp is None and analysis is not None,
            speaker_count=speaker_count,
            task_count=task_count,
            completed_task_count=completed_count,
            pending_task_count=task_count - completed_count,
            audio_available=available,
            can_resume=meeting.status == "interrupted",
            can_analyze=meeting.status in {"recorded", "transcribed"} and has_transcript,
            title_source=meeting.title_source or "upload",
        )


@router.patch("/{meeting_id}")
def patch_meeting(meeting_id: UUID, data: MeetingTitlePatch) -> MeetingResponse:
    with Session(database.engine) as db, db.begin():
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        meeting.title = data.title
        meeting.title_source = "manual"
        meeting.updated_at = datetime.now(UTC).isoformat()
    return get_meeting(meeting_id)


@router.post("/{meeting_id}/finish")
def finish_interrupted_meeting(meeting_id: UUID) -> MeetingResponse:
    with Session(database.engine) as db, db.begin():
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status == "recording":
            raise HTTPException(409, "Meeting is actively recording")

        if meeting.status == "recorded":
            if meeting.source != "microphone":
                return get_meeting(meeting_id)
            session_keys = set(db.scalars(
                select(RecordingSession.storage_key).where(
                    RecordingSession.meeting_id == meeting_id,
                )
            ).all())
            if not needs_consolidation(meeting, session_keys):
                return get_meeting(meeting_id)
        elif meeting.status != "interrupted" or meeting.source != "microphone":
            raise HTTPException(409, "Meeting is not eligible for finalization")

        parts = list(db.scalars(
            select(RecordingSession)
            .where(RecordingSession.meeting_id == meeting_id)
            .order_by(RecordingSession.sequence)
        ).all())
        completed = [part for part in parts if part.status in {"completed", "interrupted"}]
        if not completed:
            raise HTTPException(422, "No received audio to finalize")

        if meeting.status == "interrupted":
            total_ms = max(
                part.offset_ms + part.duration_ms for part in completed
            )
            meeting.duration_seconds = total_ms / 1000
            meeting.status = "recorded"
            meeting.updated_at = datetime.now(UTC).isoformat()
            meeting.storage_key = (
                completed[0].storage_key if len(completed) == 1 else None
            )

    try:
        consolidate(meeting_id)
    except (OSError, ValueError) as error:
        raise HTTPException(503, "Audio consolidation could not be completed") from error
    return get_meeting(meeting_id)


@router.post("/{meeting_id}/retry-consolidation")
def retry_consolidation(meeting_id: UUID) -> MeetingResponse:
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status not in {"recorded", "transcribed"}:
            raise HTTPException(409, "Meeting is not ready for consolidation")
    try:
        consolidate(meeting_id)
    except (OSError, ValueError) as error:
        raise HTTPException(503, "Audio consolidation could not be completed") from error
    return get_meeting(meeting_id)


@router.delete("/{meeting_id}", status_code=204)
def delete_meeting(meeting_id: UUID) -> None:
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        if meeting.status in {"recording", "submitting", "processing", "queued", "transcribing", "submission_unknown"}:
            raise HTTPException(409, "Meeting is actively recording or processing")
        active_session = db.scalar(
            select(RecordingSession.id).where(
                RecordingSession.meeting_id == meeting_id,
                RecordingSession.status == "recording",
            )
        )
        if active_session:
            raise HTTPException(409, "Meeting is actively recording")

        keys = set()
        if meeting.storage_key:
            keys.add(meeting.storage_key)
        session_keys = db.scalars(
            select(RecordingSession.storage_key).where(
                RecordingSession.meeting_id == meeting_id
            )
        ).all()
        keys.update(session_keys)

        # Determine whether another meeting references the same file.
        referenced = set(
            db.scalars(
                select(Meeting.storage_key).where(
                    Meeting.id != meeting_id,
                    Meeting.storage_key.is_not(None),
                )
            ).all()
        )
        referenced.update(
            db.scalars(
                select(RecordingSession.storage_key).where(
                    RecordingSession.meeting_id != meeting_id
                )
            ).all()
        )

        owned_keys = keys - referenced

        for model in (
            AnalysisStatus,
            TaskSuggestion,
            TaskInitialization,
            SpeakerSuggestionDismissal,
            SpeakerAlias,
            Task,
            SegmentEdit,
            SpeakerName,
            AnalysisStamp,
            MeetingAnalysis,
            LiveTurn,
            RecordingSession,
            Transcript,
        ):
            db.execute(model.__table__.delete().where(model.__table__.c.meeting_id == meeting_id))
        # Retain only the opaque key so a delayed retry cannot recreate deleted audio.
        db.execute(
            UploadReceipt.__table__.update()
            .where(UploadReceipt.meeting_id == meeting_id)
            .values(meeting_id=None, file_hash=None, response_json=None)
        )
        db.delete(meeting)
        db.commit()

    root = settings.upload_dir.resolve()
    for key in owned_keys:
        path = (root / key).resolve()
        if not path.is_relative_to(root):
            continue
        try:
            path.unlink(missing_ok=True)
        except OSError:
            import logging
            logging.getLogger(__name__).warning("Meeting audio cleanup failed")


@router.get(
    "/{meeting_id}/audio",
    response_class=FileResponse,
)
def play_audio(meeting_id: UUID, download: bool = False) -> FileResponse:

    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)

        if not meeting:
            raise HTTPException(404, "Meeting not found")

        key = meeting.storage_key
        session_keys = set(db.scalars(
            select(RecordingSession.storage_key).where(
                RecordingSession.meeting_id == meeting_id,
            )
        ).all())

        if needs_consolidation(meeting, session_keys):
            raise HTTPException(
                409,
                "Audio processing is incomplete; retry audio consolidation",
            )
    if not key:
        raise HTTPException(
            409,
            "Recording is not ready for playback",
        )

    # Restrict file access to the configured uploads directory.
    root = settings.upload_dir.resolve()
    path = (root / key).resolve()

    if not path.is_relative_to(root) or not path.is_file():
        raise HTTPException(404, "Audio file unavailable")

    media_type = AUDIO_TYPES.get(path.suffix.lower())

    if not media_type:
        raise HTTPException(415, "Unsupported audio format")

    # Support browser playback and HTTP range requests.
    headers = {"Cache-Control": "private, no-store"}
    if download:
        headers["Content-Disposition"] = (
            f'attachment; filename="{safe_audio_filename(meeting.title, path.suffix)}"'
        )
    return FileResponse(path, media_type=media_type, headers=headers)
