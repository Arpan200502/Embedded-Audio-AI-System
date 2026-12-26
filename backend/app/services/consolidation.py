import logging
import wave
from uuid import UUID, uuid4

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, RecordingSession

logger = logging.getLogger(__name__)


def consolidate(meeting_id: UUID) -> None:
    """Merge recording sessions into a single playable WAV."""

    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)

        # Skip incomplete or already consolidated meetings.
        if not meeting or meeting.status != "recorded" or meeting.storage_key:
            return

        parts = db.scalars(
            select(RecordingSession)
            .where(RecordingSession.meeting_id == meeting_id)
            .order_by(RecordingSession.sequence)
        ).all()

        expected = round((meeting.duration_seconds or 0) * 16000)

    if len(parts) < 2 or expected <= 0:
        raise ValueError("Missing recording sessions")

    folder = settings.upload_dir

    output = folder / f"{meeting_id}-{uuid4()}.wav"

    total = 0

    file = output.open("xb")

    try:
        with file, wave.open(file, "wb") as dest:
            dest.setparams((1, 2, 16000, 0, "NONE", "not compressed"))

            for part in parts:
                # Detect gaps or incorrect session ordering.
                if total != part.offset_ms * 16:
                    raise ValueError("Unexpected session offset")

                path = folder / part.storage_key

                with wave.open(str(path), "rb") as src:
                    if src.getparams()[:3] != (1, 2, 16000):
                        raise ValueError("Incompatible audio format")

                    if src.getnframes() != part.duration_ms * 16:
                        raise ValueError("Incorrect session duration")

                    # Copy one second at a time to bound memory usage.
                    while data := src.readframes(16000):
                        dest.writeframesraw(data)
                        total += len(data) // 2

        # Verify the merged recording before publishing it.
        with wave.open(str(output), "rb") as check:
            if total != expected or check.getnframes() != expected:
                raise ValueError("Incomplete merged recording")

        with Session(database.engine) as db, db.begin():
            result = db.execute(
                update(Meeting)
                .where(
                    Meeting.id == meeting_id,
                    Meeting.storage_key.is_(None),
                )
                .values(storage_key=output.name)
            )

            if result.rowcount != 1:
                raise ValueError("Meeting already updated")

    except (wave.Error, EOFError) as exc:
        output.unlink(missing_ok=True)
        raise ValueError("Invalid WAV session") from exc

    except Exception:
        output.unlink(missing_ok=True)
        raise

    # Delete redundant files only after the database commit succeeds.
    for part in parts:
        try:
            (folder / part.storage_key).unlink(missing_ok=True)

        except OSError:
            logger.warning(
                "Could not remove session %s",
                part.id,
            )
