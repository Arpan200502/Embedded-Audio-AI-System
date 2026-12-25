from pathlib import Path

import httpx

from app.config import settings


def client() -> httpx.Client:
    api_key = settings.assemblyai_api_key

    if not api_key:
        raise ValueError("AssemblyAI API key is missing")

    return httpx.Client(
        base_url="https://api.assemblyai.com/v2/",
        headers={
            "Authorization": api_key.get_secret_value()
        },
        timeout=settings.request_timeout_seconds,
    )


def submit(path: Path) -> str:
    with client() as api, path.open("rb") as audio:

        upload = api.post(
            "upload",
            content=audio,
            headers={
                "Content-Type": "application/octet-stream"
            },
        ).raise_for_status()

        upload_url = upload.json()["upload_url"]

        job = api.post(
            "transcript",
            json={
                "audio_url": upload_url,
                "speech_models": ["assemblyai-stt-3-7"],
                "speaker_labels": True,
            },
        ).raise_for_status()

        return job.json()["id"]

def fetch(job_id: str) -> dict:
    with client() as api:
        response = api.get(
            f"transcript/{job_id}"
        )

        response.raise_for_status()

        return response.json()