import wave
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID, uuid4

from sqlalchemy import update
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, RecordingSession, add_session
from app.services.consolidation import consolidate


@contextmanager
def open_recording(path: Path) -> Iterator[wave.Wave_write]:
    with path.open("xb") as file, wave.open(file, "wb") as wav:
        wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))

        yield wav


class ResumeError(ValueError):
    """Raised when a meeting is unavailable for resumption."""


class Recording:
    def __init__(
        self,
        meeting_id: UUID | None = None,
    ) -> None:
        self.frames = 0

        settings.upload_dir.mkdir(
            parents=True,
            exist_ok=True,
        )

        with ExitStack() as stack:
            with Session(database.engine) as db, db.begin():
                if meeting_id is None:
                    meeting = Meeting(
                        id=uuid4(),
                        title="Live meeting",
                        source="microphone",
                        status="recording",
                        created_at=datetime.now(UTC).isoformat(),
                        updated_at=datetime.now(UTC).isoformat(),
                        title_source="upload",
                    )

                    db.add(meeting)
                    db.flush()

                else:
                    # Claim an interrupted meeting atomically.
                    meeting = db.scalar(
                        update(Meeting)
                        .where(
                            Meeting.id == meeting_id,
                            Meeting.source == "microphone",
                            Meeting.status == "interrupted",
                        )
                        .values(status="recording")
                        .returning(Meeting)
                    )

                    if meeting is None:
                        raise ResumeError("Meeting cannot be resumed")
                part = add_session(db, meeting)

                self.id = meeting.id
                self.session_id = part.id
                self.sequence = part.sequence
                self.offset_ms = part.offset_ms
                self.turn_offset = part.turn_offset

                self.path = settings.upload_dir / part.storage_key

                self.wav = stack.enter_context(open_recording(self.path))

            self.stack = stack.pop_all()

    def append(self, chunk: bytes) -> None:
        frames = len(chunk) // 2

        limit = settings.max_audio_duration_minutes * 60 * 16000

        previous_frames = self.offset_ms * 16

        if previous_frames + self.frames + frames > limit:
            raise ValueError("Recording limit reached")

        self.wav.writeframes(chunk)

        self.frames += frames

    def finish(self, stopped: bool) -> None:
        self.stack.close()

        with Session(database.engine) as db, db.begin():
            part = db.get(
                RecordingSession,
                self.session_id,
            )

            meeting = db.get(Meeting, self.id)

            if not part or not meeting or part.status != "recording":
                return

            # Handle recordings that received no audio.
            if self.frames == 0:
                db.delete(part)

                if part.sequence == 1:
                    db.flush()
                    db.delete(meeting)

                else:
                    meeting.status = "interrupted"

            else:
                part.duration_ms = self.frames // 16

                part.status = "completed" if stopped else "interrupted"

                meeting.duration_seconds = (part.offset_ms + part.duration_ms) / 1000

                meeting.status = "recorded" if stopped else "interrupted"
                meeting.updated_at = datetime.now(UTC).isoformat()

                # Multiple sessions require audio consolidation.
                meeting.storage_key = part.storage_key if part.sequence == 1 else None

        if self.frames == 0:
            self.path.unlink(missing_ok=True)

        # Merge only when the user finishes a multi-session meeting.
        elif stopped and self.sequence > 1:
            consolidate(self.id)
