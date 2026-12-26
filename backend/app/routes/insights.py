import hashlib
import json
import re
from datetime import UTC, datetime
from threading import Lock
from uuid import UUID

import groq
from fastapi import APIRouter, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy import func, select

from app import database
from app.config import settings
from app.database import (
    AnalysisStamp,
    AnalysisStatus,
    Meeting,
    MeetingAnalysis,
    Task,
    TaskSuggestion,
    SpeakerAlias,
    SpeakerName,
    SpeakerSuggestionDismissal,
    TaskInitialization,
)
from app.routes.transcripts import get_transcript
from app.schemas.insights import Insights, SavedInsights, SpeakerStats
from app.schemas.transcript import Result
from app.schemas.corrections import DismissSpeaker, MergeSpeakers
from app.services.intelligence import (
    AnalysisError,
    AnalysisBudgetError,
    analyze_meeting,
    prepare_transcript,
)
from app.services.speakers import summarize_speakers
from app.services.rate_limit import enforce

router = APIRouter(
    prefix="/meetings",
    tags=["Insights"],
)

active: set[UUID] = set()
guard = Lock()


def normalize_task(text: str) -> str:
    return re.sub(r"\s+", " ", text.strip().lower())


def fingerprint(transcript: Result) -> str:
    """Identify changes to the actual LLM input."""

    payload = json.dumps(
        prepare_transcript(transcript),
        ensure_ascii=False,
        sort_keys=True,
    )

    # Invalidate cached results when the analysis schema changes.
    versioned_payload = f"v4:{payload}"

    return hashlib.sha256(versioned_payload.encode()).hexdigest()


def current(meeting_id: UUID, digest: str) -> bool:
    with Session(database.engine) as db:
        stamp = db.get(AnalysisStamp, meeting_id)

        return stamp is not None and stamp.fingerprint == digest


def load_saved(meeting_id: UUID) -> Insights | None:
    with Session(database.engine) as db:
        row = db.get(MeetingAnalysis, meeting_id)

        if row is None:
            return None

        # Normalize saved records created before the current response schema.
        data = json.loads(row.result)
        data.setdefault("speaker_suggestions", [])
        data.setdefault("meeting_title", None)
        data.setdefault("commitments", [])
        data.setdefault("financial_insights", [])
        for action in data.get("actions", []):
            action.setdefault("assignee_label", None)

        return Insights.model_validate(data)


@router.get("/{meeting_id}/insights")
def get_insights(meeting_id: UUID) -> SavedInsights:
    saved = load_saved(meeting_id)

    if saved is None:
        raise HTTPException(404, "No saved analysis")

    digest = fingerprint(get_transcript(meeting_id))

    # Keep previous insights available while indicating staleness.
    return SavedInsights(
        **saved.model_dump(),
        stale=not current(meeting_id, digest),
    )


@router.get("/{meeting_id}/analysis-status")
def get_analysis_status(meeting_id: UUID) -> dict:
    with Session(database.engine) as db:
        if not db.get(database.Meeting, meeting_id):
            raise HTTPException(404, "Meeting not found")
        row = db.get(AnalysisStatus, meeting_id)

    if row is None:
        return {
            "status": "idle",
            "phase": None,
            "chunks_done": 0,
            "chunks_total": 0,
            "progress": 0,
            "updated_at": None,
        }

    progress = (
        round(100 * row.chunks_done / row.chunks_total)
        if row.chunks_total > 0
        else 0
    )
    if row.status == "complete":
        progress = 100
    elif progress >= 100:
        progress = 99

    return {
        "status": row.status,
        "phase": row.phase,
        "chunks_done": row.chunks_done,
        "chunks_total": row.chunks_total,
        "progress": progress,
        "updated_at": row.updated_at,
    }


@router.post("/{meeting_id}/analyze")
def analyze(meeting_id: UUID, force: bool = False) -> Insights:
    enforce(
        str(meeting_id),
        "analysis_force" if force else "analysis",
        settings.analysis_rate_limit,
    )
    completed = False

    # Prevent duplicate requests for the same meeting.
    with guard:
        if meeting_id in active:
            raise HTTPException(
                409,
                "Analysis already running",
            )

        active.add(meeting_id)

    try:
        transcript = get_transcript(meeting_id)

        if transcript.status != "completed":
            raise HTTPException(
                409,
                "Complete transcription first",
            )

        if not any(segment.text.strip() for segment in transcript.segments):
            raise HTTPException(
                422,
                "No speech segments to analyze",
            )

        digest = fingerprint(transcript)

        saved = load_saved(meeting_id)
        now = datetime.now(UTC).isoformat()
        with Session(database.engine) as db, db.begin():
            db.merge(AnalysisStatus(
                meeting_id=meeting_id,
                status="running",
                phase="chunking" if len(prepare_transcript(transcript)) > 20 else "analysis",
                chunks_done=0,
                chunks_total=min(
                    settings.analysis_max_chunks,
                    max(1, len(prepare_transcript(transcript)) // 20),
                ),
                updated_at=now,
            ))

        # Avoid consuming LLM tokens for unchanged transcripts.
        if saved is not None and current(meeting_id, digest) and not force:
            with Session(database.engine) as db, db.begin():
                db.merge(
                    AnalysisStatus(
                        meeting_id=meeting_id,
                        status="complete",
                        phase="complete",
                        chunks_done=0,
                        chunks_total=0,
                        updated_at=datetime.now(UTC).isoformat(),
                    )
                )
            completed = True
            return saved

        chunk_progress = [0, 0]

        def update_chunk_progress(done: int, total: int) -> None:
            chunk_progress[0] = done
            chunk_progress[1] = total
            with Session(database.engine) as db, db.begin():
                db.merge(
                    AnalysisStatus(
                        meeting_id=meeting_id,
                        status="running",
                        phase="chunking",
                        chunks_done=done,
                        chunks_total=total,
                        updated_at=datetime.now(UTC).isoformat(),
                    )
                )

        result = analyze_meeting(
            transcript,
            status_callback=update_chunk_progress,
        )

        # Detect edits made while the LLM was processing.
        if fingerprint(get_transcript(meeting_id)) != digest:
            raise HTTPException(
                409,
                "Transcript changed. Retry analysis.",
            )

        with Session(database.engine) as db, db.begin():
            meeting = db.get(database.Meeting, meeting_id)
            if (
                meeting
                and result.meeting_title
                and meeting.title_source != "manual"
            ):
                generic = meeting.title.lower().strip()
                if meeting.title_source == "upload":
                    if not meeting.original_filename:
                        meeting.original_filename = meeting.title
                    meeting.title = result.meeting_title.strip()
                    meeting.title_source = "ai"
                    meeting.updated_at = datetime.now(UTC).isoformat()
                elif meeting.title_source == "ai" or generic in {
                    "live meeting",
                    "meeting summary",
                    "microphone meeting",
                }:
                    meeting.title = result.meeting_title.strip()
                    meeting.title_source = "ai"
                    meeting.updated_at = datetime.now(UTC).isoformat()
            db.merge(
                MeetingAnalysis(
                    meeting_id=meeting_id,
                    result=result.model_dump_json(),
                )
            )

            db.merge(
                AnalysisStamp(
                    meeting_id=meeting_id,
                    fingerprint=digest,
                )
            )

            initialized = db.get(TaskInitialization, meeting_id)
            if initialized is None:
                existing = {
                    normalize_task(row.text)
                    for row in db.scalars(
                        select(Task).where(Task.meeting_id == meeting_id)
                    )
                }
                dismissed = {
                    normalize_task(row.text)
                    for row in db.scalars(
                        select(TaskSuggestion).where(
                            TaskSuggestion.meeting_id == meeting_id,
                            TaskSuggestion.status == "dismissed",
                        )
                    )
                }
                now = datetime.now(UTC).isoformat()
                for action in result.actions:
                    normalized = normalize_task(action.text)
                    if normalized in existing or normalized in dismissed:
                        continue
                    db.add(
                        Task(
                            meeting_id=meeting_id,
                            **action.model_dump(),
                            due_date=None,
                            origin="ai",
                            created_at=now,
                            updated_at=now,
                        )
                    )
                    existing.add(normalized)
                db.add(
                    TaskInitialization(
                        meeting_id=meeting_id,
                        revision=digest,
                        created_at=now,
                    )
                )
            elif saved is not None:
                existing = {
                    normalize_task(row.text)
                    for row in db.scalars(
                        select(Task).where(Task.meeting_id == meeting_id)
                    )
                }
                dismissed = {
                    normalize_task(row.text)
                    for row in db.scalars(
                        select(TaskSuggestion).where(
                            TaskSuggestion.meeting_id == meeting_id,
                            TaskSuggestion.status == "dismissed",
                        )
                    )
                }
                pending = {
                    normalize_task(row.text)
                    for row in db.scalars(
                        select(TaskSuggestion).where(
                            TaskSuggestion.meeting_id == meeting_id,
                            TaskSuggestion.revision == digest,
                            TaskSuggestion.status == "pending",
                        )
                    )
                }
                now = datetime.now(UTC).isoformat()
                for action in result.actions:
                    normalized = normalize_task(action.text)
                    if (
                        normalized in existing
                        or normalized in dismissed
                        or normalized in pending
                    ):
                        continue
                    db.add(
                        TaskSuggestion(
                            meeting_id=meeting_id,
                            revision=digest,
                            text=action.text,
                            assignee=action.assignee,
                            assignee_label=action.assignee_label,
                            due=action.due,
                            due_date=None,
                            priority=action.priority,
                            evidence=action.evidence,
                            status="pending",
                            created_at=now,
                        )
                    )
                    pending.add(normalized)
            db.merge(
                AnalysisStatus(
                    meeting_id=meeting_id,
                    status="complete",
                    phase="complete",
                    chunks_done=chunk_progress[0],
                    chunks_total=chunk_progress[1],
                    updated_at=datetime.now(UTC).isoformat(),
                )
            )

        completed = True
        return result

    except groq.RateLimitError as exc:
        delay = exc.response.headers.get(
            "retry-after",
            "60",
        )

        raise HTTPException(
            status_code=429,
            detail="AI rate limit reached.",
            headers={"Retry-After": delay},
        ) from exc

    except AnalysisBudgetError as exc:
        raise HTTPException(
            status_code=422,
            detail=str(exc),
        ) from exc

    except groq.APITimeoutError as exc:
        raise HTTPException(
            status_code=504,
            detail="AI provider timed out.",
        ) from exc

    except groq.APIConnectionError as exc:
        raise HTTPException(
            status_code=503,
            detail="AI provider temporarily unavailable.",
        ) from exc

    except (groq.APIError, AnalysisError) as exc:
        raise HTTPException(
            502,
            "Analysis failed. Previous insights preserved.",
        ) from exc

    finally:
        if not completed:
            with Session(database.engine) as db, db.begin():
                db.merge(
                    AnalysisStatus(
                        meeting_id=meeting_id,
                        status="failed",
                        phase="analysis",
                        chunks_done=0,
                        chunks_total=0,
                        updated_at=datetime.now(UTC).isoformat(),
                    )
                )
        with guard:
            active.discard(meeting_id)


@router.get("/{meeting_id}/speakers")
def get_speakers(
    meeting_id: UUID,
) -> list[SpeakerStats]:

    transcript = get_transcript(meeting_id)

    saved = load_saved(meeting_id)

    suggestions = []

    if saved:
        suggestions = saved.speaker_suggestions

    with Session(database.engine) as db:
        dismissed = set(db.scalars(
            select(SpeakerSuggestionDismissal.label).where(
                SpeakerSuggestionDismissal.meeting_id == meeting_id
            )
        ).all())

    suggestions = [
        suggestion for suggestion in suggestions
        if not 1 <= suggestion.segment <= len(transcript.segments)
        or transcript.segments[suggestion.segment - 1].label not in dismissed
    ]

    stats = summarize_speakers(
        transcript,
        suggestions,
    )
    with Session(database.engine) as db:
        task_counts = dict(db.execute(
            select(Task.assignee_label, func.count(Task.id))
            .where(
                Task.meeting_id == meeting_id,
                Task.assignee_label.is_not(None),
            )
            .group_by(Task.assignee_label)
        ).all())
        aliases = {
            row.source_label: row.target_label
            for row in db.scalars(
                select(SpeakerAlias).where(SpeakerAlias.meeting_id == meeting_id)
            )
        }
        dismissals = set(db.scalars(
            select(SpeakerSuggestionDismissal.label).where(
                SpeakerSuggestionDismissal.meeting_id == meeting_id
            )
        ).all())

    for row in stats:
        row.task_count = task_counts.get(row.label, 0)
        target = aliases.get(row.label)
        if target:
            row.task_count += task_counts.get(target, 0)
        row.confirmed = bool(row.name and row.name != row.label)
        row.suggestion_dismissed = row.label in dismissals
        if row.suggestion:
            segment = row.suggestion.segment
            row.suggestion_segment = segment
            if 1 <= segment <= len(transcript.segments):
                row.suggestion_timestamp_ms = transcript.segments[segment - 1].start
    return stats


@router.post("/{meeting_id}/speakers/dismiss")
def dismiss_speaker(meeting_id: UUID, data: DismissSpeaker) -> list[SpeakerStats]:
    transcript = get_transcript(meeting_id)
    labels = {segment.label or segment.speaker for segment in transcript.segments}
    if data.label not in labels:
        raise HTTPException(404, "Unknown speaker label")
    with Session(database.engine) as db, db.begin():
        db.merge(
            SpeakerSuggestionDismissal(
                meeting_id=meeting_id,
                label=data.label,
            )
        )
    return get_speakers(meeting_id)


@router.post("/{meeting_id}/speakers/merge")
def merge_speakers(meeting_id: UUID, data: MergeSpeakers) -> list[SpeakerStats]:
    if data.source_label == data.target_label:
        raise HTTPException(422, "Source and target labels must differ")

    transcript = get_transcript(meeting_id)
    labels = {
        segment.label or segment.speaker
        for segment in transcript.segments
    }
    if data.source_label not in labels or data.target_label not in labels:
        raise HTTPException(422, "Unknown speaker label")

    with Session(database.engine) as db, db.begin():
        existing = db.get(SpeakerAlias, (meeting_id, data.source_label))
        if existing and existing.target_label == data.target_label:
            return get_speakers(meeting_id)

        chain = data.target_label
        visited = {data.source_label}
        while chain:
            if chain in visited:
                raise HTTPException(422, "Circular speaker merge")
            visited.add(chain)
            alias = db.get(SpeakerAlias, (meeting_id, chain))
            chain = alias.target_label if alias else None

        db.merge(
            SpeakerAlias(
                meeting_id=meeting_id,
                source_label=data.source_label,
                target_label=data.target_label,
            )
        )
        target_name = db.get(SpeakerName, (meeting_id, data.target_label))
        for task in db.scalars(
            select(Task).where(
                Task.meeting_id == meeting_id,
                Task.assignee_label == data.source_label,
            )
        ).all():
            task.assignee_label = data.target_label
            if target_name and not task.manually_modified:
                task.assignee = target_name.name
            task.updated_at = datetime.now(UTC).isoformat()
    return get_speakers(meeting_id)


@router.get("/{meeting_id}/task-suggestions")
def list_task_suggestions(meeting_id: UUID) -> list[dict]:
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        digest = fingerprint(get_transcript(meeting_id))
        if not current(meeting_id, digest):
            raise HTTPException(409, "Suggestions are outdated")
        rows = list(db.scalars(
            select(TaskSuggestion).where(
                TaskSuggestion.meeting_id == meeting_id,
                TaskSuggestion.status == "pending",
                TaskSuggestion.revision == digest,
            )
        ).all())
        return [
            {
                "id": str(row.id),
                "meeting_id": str(row.meeting_id),
                "revision": row.revision,
                "text": row.text,
                "assignee": row.assignee,
                "assignee_label": row.assignee_label,
                "due": row.due,
                "due_date": row.due_date,
                "priority": row.priority,
                "evidence": row.evidence,
                "status": row.status,
                "created_at": row.created_at,
            }
            for row in rows
        ]


@router.post("/{meeting_id}/task-suggestions/{suggestion_id}/accept")
def accept_task_suggestion(meeting_id: UUID, suggestion_id: UUID) -> dict:
    with Session(database.engine) as db, db.begin():
        row = db.get(TaskSuggestion, suggestion_id)
        if not row or row.meeting_id != meeting_id:
            raise HTTPException(404, "Suggestion not found")
        digest = fingerprint(get_transcript(meeting_id))
        if row.revision != digest or not current(meeting_id, digest):
            raise HTTPException(409, "Suggestion is outdated")
        if row.status == "accepted":
            raise HTTPException(409, "Suggestion already accepted")
        if row.status == "dismissed":
            raise HTTPException(409, "Suggestion was dismissed")
        task = Task(
            meeting_id=meeting_id,
            text=row.text,
            assignee=row.assignee,
            assignee_label=row.assignee_label,
            due=row.due,
            due_date=row.due_date,
            priority=row.priority,
            completed=False,
            evidence=row.evidence,
            origin="ai",
            created_at=datetime.now(UTC).isoformat(),
            updated_at=datetime.now(UTC).isoformat(),
        )
        db.add(task)
        db.flush()
        row.status = "accepted"
        return {
            "id": str(task.id),
            "meeting_id": str(task.meeting_id),
            "text": task.text,
            "assignee": task.assignee,
            "assignee_label": task.assignee_label,
            "due": task.due,
            "due_date": task.due_date,
            "priority": task.priority,
            "completed": task.completed,
            "evidence": task.evidence,
            "origin": task.origin,
        }


@router.post("/{meeting_id}/task-suggestions/{suggestion_id}/dismiss")
def dismiss_task_suggestion(meeting_id: UUID, suggestion_id: UUID) -> dict[str, str]:
    with Session(database.engine) as db, db.begin():
        row = db.get(TaskSuggestion, suggestion_id)
        if not row or row.meeting_id != meeting_id:
            raise HTTPException(404, "Suggestion not found")
        if row.status == "dismissed":
            return {"status": "dismissed"}
        row.status = "dismissed"
    return {"status": "dismissed"}
