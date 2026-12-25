from uuid import UUID, uuid4

from pydantic import BaseModel, Field


class Word(BaseModel):
    text: str
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    confidence: float | None = Field(default=None, ge=0, le=1)


class Segment(BaseModel):
    id: UUID = Field(default_factory=uuid4)
    speaker: str | None = None
    start: int = Field(ge=0)
    end: int = Field(ge=0)
    text: str
    confidence: float | None = Field(default=None, ge=0, le=1)
    words: list[Word] = Field(default_factory=list)


class Result(BaseModel):
    status: str
    text: str = ""
    segments: list[Segment] = Field(default_factory=list)
