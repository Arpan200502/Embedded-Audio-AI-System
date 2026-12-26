import logging
import threading
import wave
from collections.abc import Collection
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, RecordingSession

logger = logging.getLogger(__name__)
_locks_guard = threading.Lock()
_meeting_locks: dict[UUID, threading.Lock] = {}


def needs_consolidation(
    meeting: Meeting,
    session_keys: Collection[str],
) -> bool:
    if (
        meeting.source != "microphone"
        or meeting.status not in {"recorded", "transcribed"}
    ):
        return False

    return len(session_keys) > 1 and (
        meeting.storage_key is None or meeting.storage_key in session_keys
    )


def consolidate(meeting_id: UUID) -> None:
    with _locks_guard:
        lock = _meeting_locks.setdefault(meeting_id, threading.Lock())

    with lock:
        _consolidate(meeting_id)


def _consolidate(meeting_id: UUID) -> None:
    """Merge persisted recording sessions into a single playable WAV."""
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if (
            not meeting
            or meeting.source != "microphone"
            or meeting.status not in {"recorded", "transcribed"}
        ):
            return

        parts = db.scalars(
            select(RecordingSession)
            .where(RecordingSession.meeting_id == meeting_id)
            .order_by(RecordingSession.sequence)
        ).all()
        source_keys = {part.storage_key for part in parts}
        current_key = meeting.storage_key

    if len(parts) < 2:
        if parts and current_key == parts[0].storage_key:
            return
        if current_key:
            return
        raise ValueError("Missing recording sessions")
    if any(part.status not in {"completed", "interrupted"} for part in parts):
        raise ValueError("Recording sessions are not finalized")

    expected = sum(part.duration_ms * 16 for part in parts)
    if expected <= 0:
        raise ValueError("Missing recording duration")

    folder = settings.upload_dir
    folder.mkdir(parents=True, exist_ok=True)
    resolved_folder = folder.resolve()

    # A prior output is complete only if it contains every persisted session frame.
    if current_key and current_key not in source_keys:
        existing = (folder / current_key).resolve()
        if existing.is_relative_to(resolved_folder):
            complete = False
            try:
                with wave.open(str(existing), "rb") as check:
                    complete = (
                        check.getparams()[:3] == (1, 2, 16000)
                        and check.getnframes() == expected
                    )
            except (OSError, wave.Error, EOFError):
                complete = False
            if complete:
                return
            logger.warning(
                "Rebuilding incomplete audio for meeting %s from saved sessions",
                meeting_id,
            )

    temporary = folder / f".{meeting_id}-{uuid4()}.tmp"
    output = folder / f"{meeting_id}-{uuid4()}.wav"
    published = False
    total = 0

    try:
        # Session sequence and recorded offsets define a continuous timeline;
        # offline gaps are intentionally not included.
        with temporary.open("xb") as target, wave.open(target, "wb") as dest:
            dest.setparams((1, 2, 16000, 0, "NONE", "not compressed"))

            for part in parts:
                if total != part.offset_ms * 16:
                    raise ValueError("Unexpected session offset")

                path = (folder / part.storage_key).resolve()
                if not path.is_relative_to(resolved_folder):
                    raise ValueError("Invalid recording session path")

                with wave.open(str(path), "rb") as src:
                    if src.getparams()[:3] != (1, 2, 16000):
                        raise ValueError("Incompatible audio format")
                    if src.getnframes() != part.duration_ms * 16:
                        raise ValueError("Incorrect session duration")

                    # Copy PCM frames incrementally, not whole WAV containers.
                    while data := src.readframes(16000):
                        dest.writeframesraw(data)
                        total += len(data) // 2

        if total != expected:
            raise ValueError("Incomplete merged recording")

        with wave.open(str(temporary), "rb") as check:
            if check.getparams()[:3] != (1, 2, 16000):
                raise ValueError("Invalid merged audio format")
            if check.getnframes() != expected:
                raise ValueError("Incomplete merged recording")

        # Publish only a closed and validated WAV on the same filesystem.
        temporary.replace(output)

        with Session(database.engine) as db, db.begin():
            key_condition = (
                Meeting.storage_key.is_(None)
                if current_key is None
                else Meeting.storage_key == current_key
            )
            result = db.execute(
                update(Meeting)
                .where(
                    Meeting.id == meeting_id,
                    Meeting.status.in_(("recorded", "transcribed")),
                    key_condition,
                )
                .values(
                    storage_key=output.name,
                    duration_seconds=total / 16000,
                )
            )
            if result.rowcount != 1:
                raise ValueError("Meeting audio reference changed")

        published = True

    except (wave.Error, EOFError) as exc:
        logger.warning(
            "Audio consolidation failed for meeting %s",
            meeting_id,
            exc_info=True,
        )
        raise ValueError("Invalid WAV session") from exc
    except (OSError, ValueError):
        logger.warning(
            "Audio consolidation failed for meeting %s",
            meeting_id,
            exc_info=True,
        )
        raise
    finally:
        temporary.unlink(missing_ok=True)
        if not published:
            output.unlink(missing_ok=True)

    # Delete redundant source files only after the database commit succeeds.
    for part in parts:
        if part.storage_key == output.name:
            continue
        try:
            (folder / part.storage_key).unlink(missing_ok=True)
        except OSError:
            logger.warning("Could not remove session %s", part.id)
