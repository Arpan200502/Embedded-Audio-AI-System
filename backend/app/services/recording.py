import wave
from collections.abc import Iterator
from contextlib import ExitStack, contextmanager
from datetime import UTC, datetime
from uuid import uuid4

from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting


@contextmanager
def open_recording(path: str) -> Iterator[wave.Wave_write]:
    with wave.open(path, "wb") as wav:
        yield wav


class Recording:
    def __init__(self) -> None:
        self.id = uuid4()
        self.path = settings.upload_dir / f"{self.id}.wav"
        self.frames = 0

        self.path.parent.mkdir(parents=True, exist_ok=True)

        self.stack = ExitStack()

        self.wav = self.stack.enter_context(open_recording(str(self.path)))

        self.wav.setparams((1, 2, 16000, 0, "NONE", "not compressed"))

        try:
            with Session(database.engine) as db, db.begin():
                db.add(
                    Meeting(
                        id=self.id,
                        title="Live meeting",
                        source="microphone",
                        status="recording",
                        created_at=datetime.now(UTC).isoformat(),
                    )
                )

        except Exception:
            self.stack.close()
            self.path.unlink(missing_ok=True)
            raise

    def append(self, chunk: bytes) -> None:
        frames = len(chunk) // 2

        max_frames = settings.max_audio_duration_minutes * 60 * 16000

        if self.frames + frames > max_frames:
            raise ValueError("Recording limit reached")

        self.wav.writeframes(chunk)
        self.frames += frames

    def finish(self, stopped: bool) -> None:
        self.stack.close()

        with Session(database.engine) as db, db.begin():
            meeting = db.get(Meeting, self.id)

            if meeting is None:
                return

            if not self.frames:
                self.path.unlink(missing_ok=True)
                db.delete(meeting)
                return

            meeting.storage_key = self.path.name
            meeting.duration_seconds = self.frames / 16000

            meeting.status = "recorded" if stopped else "interrupted"
