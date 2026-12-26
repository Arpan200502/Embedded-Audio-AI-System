from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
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
    assignee_label: str | None
    due: str | None
    priority: Literal["High", "Medium", "Low"]

    @field_validator("assignee_label")
    @classmethod
    def check_speaker_label(
        cls,
        label: str | None,
        info: ValidationInfo,
    ) -> str | None:
        labels = (info.context or {}).get("speaker_labels")
        if label is not None and labels is not None and label not in labels:
            raise ValueError("Unknown transcript speaker label")
        return label


class Commitment(Finding):
    speaker: str | None
    due: str | None


class FinancialInsight(StrictModel):
    description: str
    amount: str | None
    currency: str | None
    frequency: str | None
    status: Literal[
        "Proposed",
        "Approved",
        "Spent",
        "Estimated",
        "Rejected",
        "Unspecified",
    ]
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
        allowed = (info.context or {}).get("allowed")
        if allowed is not None and not set(refs) <= allowed:
            raise ValueError("Unknown transcript reference")
        return refs


class Decision(Finding):
    reasoning: str | None
    alternatives: list[Finding]


class NameSuggestion(StrictModel):
    name: str
    segment: int

    @field_validator("segment")
    @classmethod
    def check_segment(
        cls,
        segment: int,
        info: ValidationInfo,
    ) -> int:
        allowed = (info.context or {}).get("allowed")
        if allowed is not None and segment not in allowed:
            raise ValueError("Unknown transcript reference")
        return segment


class Insights(StrictModel):
    meeting_title: str | None
    summary: list[Topic]
    actions: list[ActionItem]
    commitments: list[Commitment]
    financial_insights: list[FinancialInsight]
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
