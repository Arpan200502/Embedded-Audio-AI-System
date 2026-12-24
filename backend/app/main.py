from typing import Literal

from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(
    title="AI Notetaker API",
    description="API for audio transcription and meeting intelligence",
    version="0.1.0",
)


class HealthResponse(BaseModel):
    status: Literal["healthy"]


@app.get("/health", tags=["Health"])
async def health_check() -> HealthResponse:
    return HealthResponse(status="healthy")


@app.get("/", tags=["home"])
async def home() -> dict[str, str]:
    return {"status": "Live"}
