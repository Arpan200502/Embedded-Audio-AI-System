import json
import random
import time
from collections.abc import Callable

from groq import APIConnectionError, APITimeoutError, Groq
from pydantic import ValidationError

from app.config import settings
from app.schemas.insights import Insights
from app.schemas.transcript import Result
from app.services.prompts import MEETING_ANALYSIS_PROMPT


class AnalysisError(Exception):
    """Raised when meeting analysis cannot be completed."""


class AnalysisBudgetError(AnalysisError):
    """Raised when the configured request budget cannot process the transcript."""


def prepare_transcript(transcript: Result) -> list[dict]:
    # Exclude word-level metadata to reduce token consumption.
    return [
        {
            "id": index,
            "speaker": segment.speaker,
            "text": segment.text,
        }
        for index, segment in enumerate(
            transcript.segments,
            start=1,
        )
        if segment.text.strip()
    ]


def analyze_meeting(
    transcript: Result,
    status_callback: Callable[[int, int], None] | None = None,
) -> Insights:
    if not settings.groq_api_key:
        raise AnalysisError("Groq API key is missing")

    segments = prepare_transcript(transcript)

    if not segments:
        raise AnalysisError("No transcript segments available")

    full_payload_size = len(json.dumps(segments, ensure_ascii=False))
    prompt_size = len(MEETING_ANALYSIS_PROMPT)
    schema_size = len(json.dumps(Insights.model_json_schema(), ensure_ascii=False))

    # Four characters is a conservative approximation of one token for these limits.
    estimated_request_chars = prompt_size + full_payload_size + schema_size
    estimated_request_tokens = estimated_request_chars // 4
    if (
        full_payload_size <= settings.analysis_chunk_chars
        and estimated_request_tokens <= 28000
    ):
        return request_insights(segments, {segment["id"] for segment in segments})

    chunks: list[list[dict]] = []
    current: list[dict] = []
    current_size = 0
    for segment in segments:
        size = len(json.dumps(segment, ensure_ascii=False))
        if size > settings.analysis_chunk_chars:
            raise AnalysisBudgetError(
                "An individual transcript segment exceeds the configured analysis chunk budget"
            )
        if current and current_size + size > settings.analysis_chunk_chars:
            chunks.append(current)
            overlap = current[-1:]
            current = overlap.copy()
            current_size = len(json.dumps(overlap[0], ensure_ascii=False)) if overlap else 0
        current.append(segment)
        current_size += size
    if current:
        chunks.append(current)
    if len(chunks) > settings.analysis_max_chunks:
        raise AnalysisBudgetError(
            "Transcript exceeds the configured maximum analysis request budget"
        )
    if not chunks:
        raise AnalysisError("Unable to split transcript into bounded chunks")

    combined = Insights(
        meeting_title=None,
        summary=[],
        actions=[],
        decisions=[],
        risks=[],
        questions=[],
        speaker_suggestions=[],
    )
    allowed = {segment["id"] for segment in segments}

    seen = {
        "summary": set(),
        "actions": set(),
        "decisions": set(),
        "risks": set(),
        "questions": set(),
        "speaker_suggestions": set(),
    }

    for chunk_index, chunk in enumerate(chunks, start=1):
        result = request_insights(chunk, allowed)
        if status_callback:
            status_callback(chunk_index, len(chunks))
        if combined.meeting_title is None:
            combined.meeting_title = result.meeting_title
        for key in ("summary", "actions", "decisions", "risks", "questions", "speaker_suggestions"):
            for item in getattr(result, key):
                marker = json.dumps(item.model_dump(), ensure_ascii=False, sort_keys=True)
                if marker not in seen[key]:
                    seen[key].add(marker)
                    getattr(combined, key).append(item)

    evidence_groups = (
        combined.summary,
        combined.actions,
        combined.decisions,
        combined.risks,
        combined.questions,
    )
    for group in evidence_groups:
        for item in group:
            if any(ref not in allowed for ref in item.evidence):
                raise AnalysisError("Invalid evidence in consolidated analysis")
    for decision in combined.decisions:
        for alternative in decision.alternatives:
            if any(ref not in allowed for ref in alternative.evidence):
                raise AnalysisError("Invalid alternative evidence in consolidated analysis")
    return combined


def request_insights(
    segments: list[dict],
    allowed: set[int] | None = None,
) -> Insights:
    client = Groq(
        api_key=settings.groq_api_key.get_secret_value(),
        timeout=settings.request_timeout_seconds,
        max_retries=0,
    )

    with client:
        for attempt in range(settings.max_retries + 1):
            try:
                response = client.chat.completions.create(
                    model=settings.groq_model,
                    reasoning_effort="low",
                    temperature=0,
                    max_completion_tokens=3000,
                    messages=[
                        {
                            "role": "system",
                            "content": MEETING_ANALYSIS_PROMPT,
                        },
                        {
                            "role": "user",
                            "content": json.dumps(
                                segments,
                                ensure_ascii=False,
                            ),
                        },
                    ],
                    response_format={
                        "type": "json_schema",
                        "json_schema": {
                            "name": "meeting_insights",
                            "strict": True,
                            "schema": Insights.model_json_schema(),
                        },
                    },
                )
                break
            except Exception as error:
                status_code = getattr(error, "status_code", None)
                response_obj = getattr(error, "response", None)
                headers = getattr(response_obj, "headers", {}) or {}
                retry_after = headers.get("Retry-After")

                retryable = isinstance(
                    error,
                    (APIConnectionError, APITimeoutError),
                ) or status_code in (429, 500, 502, 503, 504)

                invalid = status_code in (400, 401, 403, 422)
                if invalid or not retryable or attempt >= settings.max_retries:
                    raise

                delay = (
                    float(retry_after)
                    if retry_after is not None
                    else (0.25 * (2 ** attempt))
                )
                time.sleep(delay + random.uniform(0, 0.15))

    choice = response.choices[0]

    # Reject incomplete responses instead of saving partial insights.
    if choice.finish_reason != "stop":
        raise AnalysisError("Incomplete AI response")

    content = choice.message.content

    if not content:
        raise AnalysisError("Empty AI response")

    if allowed is None:
        allowed = {segment["id"] for segment in segments}

    try:
        return Insights.model_validate_json(
            content,
            context={"allowed": allowed},
        )

    except ValidationError as error:
        raise AnalysisError("Invalid AI-generated insights") from error
