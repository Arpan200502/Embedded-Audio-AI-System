from pathlib import Path

from app.main import app
from fastapi.testclient import TestClient

client = TestClient(app)

SAMPLE_AUDIO = Path(__file__).resolve().parents[2] / "samples" / "test.mp3"
