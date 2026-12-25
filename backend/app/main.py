from contextlib import asynccontextmanager
from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

from app.config import settings
from app.database import init_db
from app.routes.audio import router as audio_router
from app.routes.live import router as live_router
from app.routes.meetings import router as meeting_router
from app.routes.transcripts import router as transcript_router


# initialize db on server start
@asynccontextmanager
async def lifespan(app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title=settings.app_name,
    description="API for audio transcription and meeting intelligence",
    version=settings.app_version,
    debug=settings.debug,
    lifespan=lifespan,
)


class HealthResponse(BaseModel):
    status: Literal["healthy"]


@app.get("/health", tags=["Health"])
async def health_check() -> HealthResponse:
    return HealthResponse(status="healthy")


@app.get("/", tags=["home"])
async def home() -> dict[str, str]:
    return {"status": "Live"}


app.include_router(audio_router)
app.include_router(meeting_router)
app.include_router(transcript_router)
app.include_router(live_router)
