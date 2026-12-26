from datetime import date
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class TaskInput(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        str_min_length=1,
    )

    text: str
    assignee: str = "Unassigned"
    due: str | None = None
    due_date: date | None = None
    priority: Literal["High", "Medium", "Low"] = "Medium"
    completed: bool = False
    evidence: list[int] = Field(default_factory=list)
    origin: Literal["ai", "manual", "transcript"] = "manual"
    assignee_label: str | None = None


class TaskPatch(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
    )

    text: str | None = Field(default=None, min_length=1, max_length=10000)
    assignee: str | None = Field(default=None, min_length=1, max_length=150)
    due: str | None = None
    due_date: date | None = None
    priority: Literal["High", "Medium", "Low"] | None = None
    completed: bool | None = None
    evidence: list[int] | None = None
    assignee_label: str | None = None


class TaskCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    text: str = Field(min_length=1, max_length=10000)
    assignee: str = "Unassigned"
    due: str | None = None
    due_date: date | None = None
    priority: Literal["High", "Medium", "Low"] = "Medium"
    completed: bool = False
    evidence: list[int] = Field(default_factory=list)
    origin: Literal["manual", "transcript"] = "manual"
    assignee_label: str | None = None
    segment_id: UUID | None = None


class TaskView(TaskInput):
    # Allow validation directly from SQLAlchemy objects.
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    created_at: str | None = None
    updated_at: str | None = None
    manually_modified: bool = False
