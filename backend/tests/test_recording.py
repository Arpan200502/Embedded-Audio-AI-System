import wave
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, RecordingSession
from app.services.recording import Recording


@pytest.fixture
def recording_storage(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
):
    engine = create_engine(f"sqlite:///{tmp_path / 'test.db'}")

    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(settings, "upload_dir", tmp_path)

    database.init_db()

    yield engine

    engine.dispose()


def test_resume_recording(recording_storage):
    first = Recording()

    first.append(bytes(3200))
    first.append(bytes(3200))

    first.finish(stopped=False)

    second = Recording(first.id)

    assert second.id == first.id
    assert second.session_id != first.session_id
    assert second.path != first.path
    assert second.offset_ms == 200

    second.append(bytes(3200))

    second.finish(stopped=True)

    # Successful consolidation removes redundant session files.
    assert not first.path.exists()
    assert not second.path.exists()
    with Session(recording_storage) as db:
        meeting = db.get(Meeting, first.id)

        assert meeting is not None
        assert meeting.status == "recorded"
        assert meeting.duration_seconds == pytest.approx(0.3)
        assert meeting.storage_key is not None

        merged = settings.upload_dir / meeting.storage_key

        assert merged.exists()

        with wave.open(str(merged), "rb") as audio:
            assert audio.getnframes() == 4800
            assert audio.getframerate() == 16000
        sessions = db.query(RecordingSession).filter_by(meeting_id=first.id).count()

        assert sessions == 2


def test_empty_resumed_recording(recording_storage):
    first = Recording()

    first.append(bytes(3200))
    first.finish(stopped=False)

    second = Recording(first.id)

    second.finish(stopped=False)

    assert first.path.exists()
    assert not second.path.exists()

    with Session(recording_storage) as db:
        meeting = db.get(Meeting, first.id)

        assert meeting is not None
        assert meeting.status == "interrupted"
        assert meeting.duration_seconds == pytest.approx(0.1)


def test_prevent_duplicate_resume(recording_storage):
    first = Recording()

    first.append(bytes(3200))
    first.finish(stopped=False)

    second = Recording(first.id)

    try:
        with pytest.raises(
            ValueError,
            match="Meeting cannot be resumed",
        ):
            Recording(first.id)

    finally:
        second.finish(stopped=False)


def test_interrupted_speech_survives_resume(recording_storage):
    import asyncio
    import json
    from unittest.mock import AsyncMock

    from app.routes.live import receive_text
    from app.routes.transcripts import get_transcript

    def receive(recording, updates):
        provider = AsyncMock()
        provider.recv.side_effect = [
            json.dumps({
                "type": "Turn", "turn_order": 0, "end_of_turn": final,
                "transcript": text,
                "words": [{"text": text, "start": 10, "end": 90}],
            })
            for text, final in updates
        ] + [ConnectionError("connection lost")]
        with pytest.raises(ConnectionError):
            asyncio.run(receive_text(AsyncMock(), provider, recording))

    first = Recording()
    first.append(bytes(3200))
    receive(first, [("first", False), ("first session", False)])
    first.finish(False)

    second = Recording(first.id)
    second.append(bytes(3200))
    receive(second, [("second", False), ("second session", True)])
    second.finish(True)

    result = get_transcript(first.id)
    assert [s.text for s in result.segments] == ["first session", "second session"]
    assert [s.start for s in result.segments] == [10, 110]
    assert result.status == "completed"
