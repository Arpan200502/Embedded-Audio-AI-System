from datetime import UTC, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    JSON,
    URL,
    ForeignKey,
    Index,
    UniqueConstraint,
    create_engine,
    func,
    select,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from app.config import settings
from app.schemas.audio import AudioMetadata, StoredAudio

engine = create_engine(URL.create("sqlite", database=str(settings.database_path)))


class Base(DeclarativeBase):
    pass


class SpeakerName(Base):
    __tablename__ = "speaker_names"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    label: Mapped[str] = mapped_column(primary_key=True)

    name: Mapped[str]


class SegmentEdit(Base):
    __tablename__ = "segment_edits"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    segment_id: Mapped[UUID] = mapped_column(primary_key=True)

    text: Mapped[str | None]
    speaker: Mapped[str | None]


class AnalysisStamp(Base):
    __tablename__ = "analysis_stamps"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    fingerprint: Mapped[str]


class Meeting(Base):
    __tablename__ = "meetings"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    title: Mapped[str]
    source: Mapped[str]
    status: Mapped[str]
    created_at: Mapped[str]
    updated_at: Mapped[str | None]
    storage_key: Mapped[str | None]
    duration_seconds: Mapped[float | None]
    title_source: Mapped[str] = mapped_column(default="upload")
    original_filename: Mapped[str | None]


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[UUID] = mapped_column(
        primary_key=True,
        default=uuid4,
    )

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        index=True,
    )

    text: Mapped[str]
    assignee: Mapped[str]
    due: Mapped[str | None]
    due_date: Mapped[str | None]
    priority: Mapped[str]

    completed: Mapped[bool] = mapped_column(default=False)

    # Preserve transcript references for AI-generated tasks.
    evidence: Mapped[list[int]] = mapped_column(
        JSON,
        default=list,
    )
    origin: Mapped[str] = mapped_column(default="manual")
    assignee_label: Mapped[str | None]
    created_at: Mapped[str | None]
    updated_at: Mapped[str | None]
    manually_modified: Mapped[bool] = mapped_column(default=False)


class TaskSuggestion(Base):
    __tablename__ = "task_suggestions"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"), index=True)
    revision: Mapped[str]
    text: Mapped[str]
    assignee: Mapped[str]
    assignee_label: Mapped[str | None]
    due: Mapped[str | None]
    due_date: Mapped[str | None]
    priority: Mapped[str]
    evidence: Mapped[list[int]] = mapped_column(JSON, default=list)
    status: Mapped[str] = mapped_column(default="pending")
    created_at: Mapped[str]


class TaskInitialization(Base):
    __tablename__ = "task_initializations"

    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"), primary_key=True)
    revision: Mapped[str]
    created_at: Mapped[str]


class SpeakerSuggestionDismissal(Base):
    __tablename__ = "speaker_suggestion_dismissals"

    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"), primary_key=True)
    label: Mapped[str] = mapped_column(primary_key=True)


class SpeakerAlias(Base):
    __tablename__ = "speaker_aliases"

    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"), primary_key=True)
    source_label: Mapped[str] = mapped_column(primary_key=True)
    target_label: Mapped[str]


class AnalysisStatus(Base):
    __tablename__ = "analysis_statuses"

    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"), primary_key=True)
    status: Mapped[str]
    phase: Mapped[str | None]
    chunks_done: Mapped[int] = mapped_column(default=0)
    chunks_total: Mapped[int] = mapped_column(default=0)
    updated_at: Mapped[str]


class MeetingAnalysis(Base):
    __tablename__ = "meeting_analyses"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    result: Mapped[str]


class Transcript(Base):
    __tablename__ = "transcripts"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    provider_id: Mapped[str | None]

    result: Mapped[str | None]


def init_db() -> None:
    Base.metadata.create_all(engine)
    migrations = (
        ("meetings", "updated_at", "TEXT"),
        ("meetings", "title_source", "TEXT NOT NULL DEFAULT 'upload'"),
        ("meetings", "original_filename", "TEXT"),
        ("tasks", "due_date", "TEXT"),
        ("tasks", "origin", "TEXT NOT NULL DEFAULT 'manual'"),
        ("tasks", "assignee_label", "TEXT"),
        ("tasks", "created_at", "TEXT"),
        ("tasks", "updated_at", "TEXT"),
        ("tasks", "manually_modified", "INTEGER NOT NULL DEFAULT 0"),
        ("task_suggestions", "assignee_label", "TEXT"),
    )

    with engine.begin() as connection:
        for table, column, declaration in migrations:
            columns = {
                row[1]
                for row in connection.exec_driver_sql(f"PRAGMA table_info({table})")
            }
            if column not in columns:
                connection.exec_driver_sql(
                    f"ALTER TABLE {table} ADD COLUMN {column} {declaration}"
                )

        connection.exec_driver_sql(
            "CREATE INDEX IF NOT EXISTS ix_tasks_meeting_id ON tasks(meeting_id)"
        )
        connection.exec_driver_sql(
            "CREATE INDEX IF NOT EXISTS ix_tasks_completed ON tasks(completed)"
        )


class UploadReceipt(Base):
    """One committed result per client upload intent, independent of file deduplication."""

    __tablename__ = "upload_receipts"

    key: Mapped[UUID] = mapped_column(primary_key=True)
    meeting_id: Mapped[UUID | None] = mapped_column(ForeignKey("meetings.id"), unique=True)
    file_hash: Mapped[str | None]
    response_json: Mapped[str | None]


def save_meeting(
    audio: StoredAudio,
    metadata: AudioMetadata,
    upload_key: UUID | None = None,
) -> None:

    meeting = Meeting(
        id=audio.id,
        title=audio.original_filename,
        source="upload",
        status="uploaded",
        created_at=datetime.now(UTC).isoformat(),
        updated_at=datetime.now(UTC).isoformat(),
        storage_key=audio.file_path.name,
        duration_seconds=metadata.duration_seconds,
        title_source="upload",
        original_filename=audio.original_filename,
    )

    with Session(engine) as db, db.begin():
        db.add(meeting)
        if upload_key is not None:
            # Commit the receipt and meeting together. A key collision rolls both back.
            db.flush()
            db.add(UploadReceipt(
                key=upload_key,
                meeting_id=meeting.id,
                file_hash=audio.file_hash,
                response_json=metadata.model_dump_json(),
            ))


class LiveTurn(Base):
    __tablename__ = "live_turns"

    meeting_id: Mapped[UUID] = mapped_column(
        ForeignKey("meetings.id"),
        primary_key=True,
    )

    turn_order: Mapped[int] = mapped_column(
        primary_key=True,
    )

    payload: Mapped[str]


class RecordingSession(Base):
    __tablename__ = "recording_sessions"

    __table_args__ = (
        UniqueConstraint("meeting_id", "sequence"),
        Index(
            "one_active_session",
            "meeting_id",
            unique=True,
            sqlite_where=text("status = 'recording'"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True)

    meeting_id: Mapped[UUID] = mapped_column(ForeignKey("meetings.id"))

    sequence: Mapped[int]

    storage_key: Mapped[str] = mapped_column(unique=True)

    offset_ms: Mapped[int]

    turn_offset: Mapped[int]

    duration_ms: Mapped[int] = mapped_column(default=0)

    status: Mapped[str]


def add_session(
    db: Session,
    meeting: Meeting,
) -> RecordingSession:

    previous = db.scalar(
        select(func.max(RecordingSession.sequence)).where(
            RecordingSession.meeting_id == meeting.id
        )
    )

    offset = round((meeting.duration_seconds or 0) * 1000)

    # Register an existing interrupted recording
    # created before session tracking was introduced.
    if previous is None and meeting.storage_key:
        db.add(
            RecordingSession(
                id=uuid4(),
                meeting_id=meeting.id,
                sequence=1,
                storage_key=meeting.storage_key,
                offset_ms=0,
                turn_offset=0,
                duration_ms=offset,
                status="interrupted",
            )
        )

        previous = 1

    last_turn = db.scalar(
        select(func.max(LiveTurn.turn_order)).where(LiveTurn.meeting_id == meeting.id)
    )

    session_id = uuid4()

    part = RecordingSession(
        id=session_id,
        meeting_id=meeting.id,
        sequence=(previous or 0) + 1,
        storage_key=f"{session_id}.wav",
        offset_ms=offset,
        turn_offset=(0 if last_turn is None else last_turn + 1),
        status="recording",
    )

    db.add(part)
    db.flush()

    return part
