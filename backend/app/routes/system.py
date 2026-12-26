import shutil
from pathlib import Path

from fastapi import APIRouter
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Meeting, RecordingSession

router = APIRouter(tags=["System"])


@router.get("/system/status")
def system_status() -> dict:
    database_available = True
    try:
        with Session(database.engine) as db:
            db.execute(select(1))
    except Exception:
        database_available = False
    return {
        "backend_available": True,
        "database_available": database_available,
        "assemblyai_configured": settings.assemblyai_api_key is not None,
        "groq_configured": settings.groq_api_key is not None,
        "ffmpeg_available": shutil.which("ffmpeg") is not None,
        "ffprobe_available": shutil.which("ffprobe") is not None,
        "supported_upload_formats": ["mp3", "wav", "m4a", "webm"],
        "max_upload_size_mb": settings.max_upload_size_mb,
        "max_recording_duration_minutes": settings.max_audio_duration_minutes,
        "confidence_threshold": settings.confidence_threshold,
    }


@router.get("/system/storage")
def system_storage() -> dict:
    root = settings.upload_dir.resolve()
    total = 0
    recording_count = 0
    if root.is_dir():
        for path in root.iterdir():
            if path.is_file():
                try:
                    resolved = path.resolve()
                    if resolved.is_relative_to(root):
                        total += resolved.stat().st_size
                        recording_count += 1
                except OSError:
                    continue

    with Session(database.engine) as db:
        meeting_count = db.scalar(
            select(func.count()).select_from(Meeting)
        ) or 0
        session_count = db.scalar(
            select(func.count()).select_from(RecordingSession)
        ) or 0
        interrupted_count = db.scalar(
            select(func.count())
            .select_from(Meeting)
            .where(Meeting.status == "interrupted")
        ) or 0

    return {
        "total_stored_audio_bytes": total,
        "number_of_stored_meetings": meeting_count,
        "number_of_stored_recordings": session_count or recording_count,
        "number_of_interrupted_recordings": interrupted_count,
    }
