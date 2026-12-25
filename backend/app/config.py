from pathlib import Path

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

BASE_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    # Application
    app_name: str = "AI Notetaker"
    app_version: str = "0.1.0"
    debug: bool = False

    # API credentials
    assemblyai_api_key: SecretStr | None = None
    groq_api_key: SecretStr | None = None

    # Audio limits
    max_upload_size_mb: int = Field(default=100, gt=0)
    max_audio_duration_minutes: int = Field(default=120, gt=0)

    # Failure recovery
    max_retries: int = Field(default=3, ge=0)
    request_timeout_seconds: int = Field(default=30, gt=0)
    # Database
    database_path: Path = BASE_DIR / "backend" / "meetings.db"
    # Storage
    upload_dir: Path = BASE_DIR / "backend" / "uploads"

    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        env_ignore_empty=True,
    )


settings = Settings()
