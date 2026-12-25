from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import URL, ForeignKey, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, Session, mapped_column

from app.config import settings
from app.schemas.audio import AudioMetadata, StoredAudio

engine = create_engine(URL.create("sqlite", database=str(settings.database_path)))


class Base(DeclarativeBase):
    pass


class Meeting(Base):
    __tablename__ = "meetings"

    id: Mapped[UUID] = mapped_column(primary_key=True)
    title: Mapped[str]
    source: Mapped[str]
    status: Mapped[str]
    created_at: Mapped[str]
    storage_key: Mapped[str | None]
    duration_seconds: Mapped[float | None]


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


def save_meeting(
    audio: StoredAudio,
    metadata: AudioMetadata,
) -> None:

    meeting = Meeting(
        id=audio.id,
        title=audio.original_filename,
        source="upload",
        status="uploaded",
        created_at=datetime.now(UTC).isoformat(),
        storage_key=audio.file_path.name,
        duration_seconds=metadata.duration_seconds,
    )

    with Session(engine) as db, db.begin():
        db.add(meeting)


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
