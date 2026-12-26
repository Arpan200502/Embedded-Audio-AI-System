from pathlib import Path
import random
import time

import httpx

from app.config import settings


def client() -> httpx.Client:
    api_key = settings.assemblyai_api_key

    if not api_key:
        raise ValueError("AssemblyAI API key is missing")

    return httpx.Client(
        base_url="https://api.assemblyai.com/v2/",
        headers={"Authorization": api_key.get_secret_value()},
        timeout=settings.request_timeout_seconds,
    )


def submit(path: Path) -> str:
    creating_job = False

    try:
        with client() as api, path.open("rb") as audio:
            upload = None
            for attempt in range(settings.max_retries + 1):
                try:
                    upload = api.post(
                        "upload",
                        content=audio,
                        headers={"Content-Type": "application/octet-stream"},
                    )
                    if upload.status_code in (429, 500, 502, 503, 504):
                        if attempt >= settings.max_retries:
                            upload.raise_for_status()
                        retry_after = upload.headers.get("Retry-After")
                        delay = float(retry_after) if retry_after else (0.25 * (2 ** attempt))
                        time.sleep(delay + random.uniform(0, 0.15))
                        audio.seek(0)
                        continue
                    upload.raise_for_status()
                    break
                except httpx.TimeoutException:
                    if attempt >= settings.max_retries:
                        raise
                    time.sleep((0.25 * (2 ** attempt)) + random.uniform(0, 0.15))
                    audio.seek(0)

            if upload is None:
                raise ValueError("Upload response unavailable")

            url = upload.json()["upload_url"]

            if not isinstance(url, str) or not url:
                raise ValueError("Missing upload URL")

            # From this point an external transcription
            # job may have been created.
            creating_job = True

            response = api.post(
                "transcript",
                json={
                    "audio_url": url,
                    "speech_models": ["assemblyai-stt-3-7"],
                    "speaker_labels": True,
                },
            ).raise_for_status()

            job_id = response.json()["id"]

            if not isinstance(job_id, str) or not job_id.strip():
                raise ValueError("Missing job ID")

            return job_id

    except httpx.HTTPStatusError as error:
        code = error.response.status_code

        if code == 429:
            delay = error.response.headers.get("Retry-After", "5")

            raise SubmissionError(
                uncertain=False,
                retry_after=delay,
            ) from error

        rejected = code in {400, 401, 403, 404, 413, 415, 422}

        raise SubmissionError(uncertain=creating_job and not rejected) from error

    except (
        httpx.RequestError,
        OSError,
        KeyError,
        TypeError,
        ValueError,
    ) as error:
        raise SubmissionError(uncertain=creating_job) from error


def fetch(job_id: str) -> dict:
    with client() as api:
        for attempt in range(settings.max_retries + 1):
            try:
                response = api.get(f"transcript/{job_id}")
                if response.status_code in (429, 500, 502, 503, 504):
                    if attempt >= settings.max_retries:
                        response.raise_for_status()
                    retry_after = response.headers.get("Retry-After")
                    delay = float(retry_after) if retry_after else (0.25 * (2 ** attempt))
                    time.sleep(delay + random.uniform(0, 0.15))
                    continue
                response.raise_for_status()
                return response.json()
            except httpx.TimeoutException:
                if attempt >= settings.max_retries:
                    raise
                time.sleep((0.25 * (2 ** attempt)) + random.uniform(0, 0.15))
        raise ValueError("Transcript status response unavailable")


class SubmissionError(Exception):
    def __init__(
        self,
        uncertain: bool,
        retry_after: str | None = None,
    ):
        self.uncertain = uncertain
        self.retry_after = retry_after
