from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
)


class StrictModel(BaseModel):
    # Reject unexpected fields and invalid data types.
    model_config = ConfigDict(
        extra="forbid",
        strict=True,
        str_strip_whitespace=True,
        str_min_length=1,
    )


class Finding(StrictModel):
    text: str
    evidence: list[int]

    @field_validator("evidence")
    @classmethod
    def check_evidence(
        cls,
        refs: list[int],
        info: ValidationInfo,
    ) -> list[int]:

        if not refs or len(refs) != len(set(refs)):
            raise ValueError("Expected distinct evidence references")

        # Reject references to nonexistent transcript segments.
        allowed = (info.context or {}).get("allowed")

        if allowed is not None and not set(refs) <= allowed:
            raise ValueError("Unknown transcript reference")

        return refs


class Topic(Finding):
    topic: str


class ActionItem(Finding):
    assignee: str
    due: str | None
    priority: Literal["High", "Medium", "Low"]


class Decision(Finding):
    reasoning: str | None
    alternatives: list[Finding]


class NameSuggestion(StrictModel):
    name: str
    segment: int


class Insights(StrictModel):
    meeting_title: str | None
    summary: list[Topic]
    actions: list[ActionItem]
    decisions: list[Decision]
    risks: list[Finding]
    questions: list[Finding]
    speaker_suggestions: list[NameSuggestion]


class SavedInsights(Insights):
    stale: bool


class SpeakerStats(StrictModel):
    label: str | None
    name: str | None
    segments: int = 0
    duration_ms: int = 0
    percentage: float = 0.0
    suggestion: NameSuggestion | None = None
    confirmed: bool = False
    task_count: int = 0
    suggestion_segment: int | None = None
    suggestion_timestamp_ms: int | None = None
    suggestion_dismissed: bool = False
