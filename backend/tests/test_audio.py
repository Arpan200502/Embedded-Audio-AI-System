from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)

SAMPLE_AUDIO = Path(__file__).resolve().parents[2] / "samples" / "test.mp3"
