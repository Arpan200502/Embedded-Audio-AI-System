from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import UUID, uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.routes import audio, meetings
from app.schemas.audio import AudioMetadata


def metadata(stored):
    return AudioMetadata(
        id=stored.id, original_filename=stored.original_filename,
        format="wav", codec="pcm_s16le", size_bytes=stored.size_bytes,
        duration_seconds=1, sample_rate=16000, channels=1,
    )


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'uploads.db'}")
    monkeypatch.setattr(database, "engine", engine)
    monkeypatch.setattr(settings, "upload_dir", tmp_path)
    monkeypatch.setattr(audio, "inspect_audio", metadata)
    monkeypatch.setattr(audio, "enforce", lambda *args: None)
    database.init_db()
    app = FastAPI()
    app.include_router(audio.router)
    app.include_router(meetings.router)
    with TestClient(app) as test_client:
        yield test_client
    engine.dispose()


def upload(client, key, body=b"example", name="meeting.wav"):
    return client.post(
        "/audio/upload",
        files={"file": (name, body, "audio/wav")},
        headers={"Idempotency-Key": str(key)} if key else {},
    )


def assert_single_upload(tmp_path, result):
    with Session(database.engine) as db:
        assert list(db.scalars(select(database.Meeting.id))) == [UUID(result["id"])]
        assert len(list(db.scalars(select(database.UploadReceipt)))) == 1
    assert list(tmp_path.glob("*.wav")) == [tmp_path / (result["id"] + ".wav")]


def test_lost_response_replays_after_reopening_database(client, tmp_path, monkeypatch):
    key = uuid4()
    first = upload(client, key)
    assert first.status_code == 201
    database.engine.dispose()
    database.init_db()
    monkeypatch.setattr(audio, "inspect_audio", lambda _: pytest.fail("repeated inspection"))
    retry = upload(client, key)
    assert retry.status_code == 201
    assert retry.json() == first.json()
    assert_single_upload(tmp_path, first.json())


def test_simultaneous_requests_commit_once(client, tmp_path, monkeypatch):
    key = uuid4()
    barrier = Barrier(2, timeout=10)

    def inspect(stored):
        barrier.wait()
        return metadata(stored)

    monkeypatch.setattr(audio, "inspect_audio", inspect)
    with ThreadPoolExecutor(max_workers=2) as pool:
        first, second = pool.map(lambda _: upload(client, key), range(2))
    assert first.status_code == second.status_code == 201
    assert first.json() == second.json()
    assert_single_upload(tmp_path, first.json())


def test_changed_payload_and_deleted_meeting(client, tmp_path):
    key = uuid4()
    original = upload(client, key).json()
    assert upload(client, key, body=b"changed").status_code == 409
    assert upload(client, key, name="other.wav").status_code == 409
    assert_single_upload(tmp_path, original)
    assert client.delete("/meetings/" + original["id"]).status_code == 204
    assert upload(client, key).status_code == 410
    assert not list(tmp_path.glob("*.wav"))
    with Session(database.engine) as db:
        assert db.scalar(select(database.Meeting.id)) is None
        receipt = db.get(database.UploadReceipt, key)
        assert receipt.response_json is None and receipt.file_hash is None


def test_independent_uploads_and_legacy_clients(client):
    results = [upload(client, key) for key in (uuid4(), uuid4(), None, None)]
    assert all(response.status_code == 201 for response in results)
    assert len({response.json()["id"] for response in results}) == 4


def test_invalid_requests_do_not_reserve_key(client, tmp_path):
    key = uuid4()
    assert upload(client, "invalid").status_code == 422
    assert upload(client, key, body=b"").status_code == 400
    valid = upload(client, key)
    assert valid.status_code == 201
    assert_single_upload(tmp_path, valid.json())
