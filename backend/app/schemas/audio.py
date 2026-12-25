from pathlib import Path
from uuid import UUID

from pydantic import BaseModel, Field


class AudioMetadata(BaseModel):
    id: UUID
    original_filename: str
    format: str
    codec: str
    size_bytes: int = Field(gt=0)
    duration_seconds: float | None = Field(default=None, gt=0)
    sample_rate: int = Field(gt=0)
    channels: int = Field(gt=0)


class StoredAudio(BaseModel):
    id: UUID
    original_filename: str
    file_path: Path
    size_bytes: int = Field(gt=0)
    file_hash: str
