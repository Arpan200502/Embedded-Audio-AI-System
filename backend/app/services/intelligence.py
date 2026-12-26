import json
import logging
import random
import time
from collections.abc import Callable

from groq import APIConnectionError, APITimeoutError, Groq
from pydantic import BaseModel, ValidationError

from app.config import settings
from app.schemas.insights import Insights
from app.schemas.transcript import Result
from app.services.prompts import MEETING_ANALYSIS_PROMPT

MAX_REQUEST_TOKENS = 28000
MAX_COMPLETION_TOKENS = 3000
REQUEST_OVERHEAD_TOKENS = 512
logger = logging.getLogger(__name__)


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
            "speaker_label": segment.label,
            "text": segment.text,
        }
        for index, segment in enumerate(
            transcript.segments,
            start=1,
        )
        if segment.text.strip()
    ]


def speaker_directory(segments: list[dict]) -> dict[str, list[str]]:
    directory: dict[str, set[str]] = {}
    for segment in segments:
        label = segment.get("speaker_label")
        display_name = segment.get("speaker")
        if isinstance(label, str) and label.strip():
            names = directory.setdefault(label, set())
            if isinstance(display_name, str) and display_name.strip():
                names.add(display_name.strip())
    return {
        label: sorted(names)
        for label, names in directory.items()
    }


def request_payload(
    segments: list[dict],
    speakers: dict[str, list[str]],
) -> dict[str, object]:
    return {
        "speaker_directory": [
            {
                "label": label,
                "display_names": display_names,
            }
            for label, display_names in speakers.items()
        ],
        "segments": segments,
    }


def resolve_speaker_reference(
    reference: str,
    directory: dict[str, list[str]],
) -> str | None:
    if reference in directory:
        return reference

    representations: dict[str, set[str]] = {}
    for label, display_names in directory.items():
        for value in (label, f"Speaker {label}", *display_names):
            representations.setdefault(value.strip().casefold(), set()).add(label)

    matches = representations.get(reference.strip().casefold(), set())
    return next(iter(matches)) if len(matches) == 1 else None


def normalize_speaker_references(
    payload: object,
    directory: dict[str, list[str]],
) -> object:
    if not isinstance(payload, dict):
        return payload

    actions = payload.get("actions")
    if isinstance(actions, list):
        for index, action in enumerate(actions):
            if not isinstance(action, dict):
                continue
            reference = action.get("assignee_label")
            if (
                not isinstance(reference, str)
                or not reference.strip()
            ):
                continue
            resolved = resolve_speaker_reference(reference, directory)
            if resolved is not None:
                action["assignee_label"] = resolved
                continue

            action["assignee_label"] = None
            assignee = action.get("assignee")
            reference_key = reference.strip().casefold()
            assignee_key = (
                assignee.strip().casefold()
                if isinstance(assignee, str)
                else ""
            )
            if (
                assignee_key
                in {
                    reference_key,
                    f"speaker {reference_key}",
                    "unknown",
                    "unknown speaker",
                    "unassigned",
                }
            ):
                action["assignee"] = "Unassigned"
            logger.warning(
                "Ignoring unresolved AI speaker ownership reference "
                "(action_index=%d)",
                index,
            )

    commitments = payload.get("commitments")
    if isinstance(commitments, list):
        for index, commitment in enumerate(commitments):
            if not isinstance(commitment, dict):
                continue
            reference = commitment.get("speaker")
            if (
                not isinstance(reference, str)
                or not reference.strip()
            ):
                continue
            if reference in directory:
                continue

            resolved = resolve_speaker_reference(reference, directory)
            if resolved is not None:
                if reference in directory[resolved]:
                    continue
                commitment["speaker"] = resolved
            else:
                commitment["speaker"] = None
                logger.warning(
                    "Ignoring unresolved AI commitment speaker reference "
                    "(commitment_index=%d)",
                    index,
                )

    return payload


def aggregation_marker(group: str, item: BaseModel) -> str:
    item_data = item.model_dump()
    if group == "actions":
        value = {"text": " ".join(item_data["text"].lower().split())}
    elif group == "commitments":
        value = {
            "text": " ".join(item_data["text"].lower().split()),
            "speaker": (item_data["speaker"] or "").lower(),
        }
    elif group == "financial_insights":
        value = {
            "description": " ".join(item_data["description"].lower().split())
        }
    else:
        value = item_data

    def without_evidence(value: object) -> object:
        if isinstance(value, dict):
            return {
                key: without_evidence(child)
                for key, child in value.items()
                if key != "evidence"
            }
        if isinstance(value, list):
            return [without_evidence(child) for child in value]
        return value

    return json.dumps(
        without_evidence(value),
        ensure_ascii=False,
        sort_keys=True,
    )


def analyze_meeting(
    transcript: Result,
    status_callback: Callable[[int, int], None] | None = None,
) -> Insights:
    if not settings.groq_api_key:
        raise AnalysisError("Groq API key is missing")

    segments = prepare_transcript(transcript)

    if not segments:
        raise AnalysisError("No transcript segments available")

    all_speakers = speaker_directory(segments)
    full_payload_size = len(
        json.dumps(
            request_payload(segments, all_speakers),
            ensure_ascii=False,
        )
    )
    segment_payload_size = len(json.dumps(segments, ensure_ascii=False))
    prompt_size = len(MEETING_ANALYSIS_PROMPT)
    schema_size = len(json.dumps(Insights.model_json_schema(), ensure_ascii=False))

    # Count each character as a token to conservatively reserve output and overhead.
    estimated_request_tokens = (
        prompt_size
        + full_payload_size
        + schema_size
        + REQUEST_OVERHEAD_TOKENS
        + MAX_COMPLETION_TOKENS
    )
    if (
        segment_payload_size <= settings.analysis_chunk_chars
        and estimated_request_tokens <= MAX_REQUEST_TOKENS
    ):
        return request_insights(
            segments,
            {segment["id"] for segment in segments},
            all_speakers,
        )

    directory_overhead = len(
        json.dumps(
            request_payload([], all_speakers),
            ensure_ascii=False,
        )
    )
    payload_budget = (
        MAX_REQUEST_TOKENS - MAX_COMPLETION_TOKENS - REQUEST_OVERHEAD_TOKENS
        - prompt_size - schema_size - directory_overhead
    )
    chunk_limit = min(settings.analysis_chunk_chars, payload_budget)
    if chunk_limit <= 2:
        raise AnalysisBudgetError(
            "Analysis prompt and schema exceed the configured provider request budget"
        )

    chunks: list[list[dict]] = []
    current: list[dict] = []
    current_size = 2
    for segment in segments:
        size = len(json.dumps(segment, ensure_ascii=False))
        if size + 2 > chunk_limit:
            raise AnalysisBudgetError(
                "An individual transcript segment exceeds the configured analysis request budget"
            )
        addition = size + (1 if current else 0)
        if current and current_size + addition > chunk_limit:
            chunks.append(current)
            overlap = current[-1:]
            overlap_size = (
                2 + len(json.dumps(overlap[0], ensure_ascii=False))
                if overlap
                else 2
            )
            if overlap_size + size + 1 <= chunk_limit:
                current = overlap.copy()
                current_size = overlap_size
            else:
                current = []
                current_size = 2
            addition = size + (1 if current else 0)
        current.append(segment)
        current_size += addition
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
        commitments=[],
        financial_insights=[],
        decisions=[],
        risks=[],
        questions=[],
        speaker_suggestions=[],
    )
    allowed = {segment["id"] for segment in segments}

    seen: dict[str, dict[str, int]] = {
        "summary": {},
        "actions": {},
        "commitments": {},
        "financial_insights": {},
        "decisions": {},
        "risks": {},
        "questions": {},
        "speaker_suggestions": {},
    }

    for chunk_index, chunk in enumerate(chunks, start=1):
        result = request_insights(
            chunk,
            allowed,
            speaker_directory(chunk),
        )
        if status_callback:
            status_callback(chunk_index, len(chunks))
        if combined.meeting_title is None:
            combined.meeting_title = result.meeting_title
        for key in (
            "summary",
            "actions",
            "commitments",
            "financial_insights",
            "decisions",
            "risks",
            "questions",
            "speaker_suggestions",
        ):
            for item in getattr(result, key):
                marker = aggregation_marker(key, item)
                existing_index = seen[key].get(marker)
                if existing_index is None:
                    seen[key][marker] = len(getattr(combined, key))
                    getattr(combined, key).append(item)
                    continue
                item_data = item.model_dump()
                previous = getattr(combined, key)[existing_index]
                previous_data = previous.model_dump()
                updates = {}
                if "evidence" in item_data:
                    evidence = sorted(
                        set(previous_data["evidence"] + item_data["evidence"])
                    )
                    updates["evidence"] = evidence
                if "alternatives" in item_data:
                    previous_alternatives = {
                        " ".join(alternative["text"].lower().split()): alternative
                        for alternative in previous_data["alternatives"]
                    }
                    alternatives = []
                    for alternative in item_data["alternatives"]:
                        previous_alternative = previous_alternatives.get(
                            " ".join(alternative["text"].lower().split())
                        )
                        if previous_alternative:
                            alternative["evidence"] = sorted(
                                set(
                                    previous_alternative["evidence"]
                                    + alternative["evidence"]
                                )
                            )
                        alternatives.append(alternative)
                    updates["alternatives"] = alternatives
                if updates:
                    getattr(combined, key)[existing_index] = item.model_copy(
                        update=updates
                    )

    evidence_groups = (
        combined.summary,
        combined.actions,
        combined.commitments,
        combined.financial_insights,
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
    if any(item.segment not in allowed for item in combined.speaker_suggestions):
        raise AnalysisError("Invalid speaker evidence in consolidated analysis")
    return combined


def request_insights(
    segments: list[dict],
    allowed: set[int] | None = None,
    speakers: dict[str, list[str]] | None = None,
) -> Insights:
    if speakers is None:
        speakers = speaker_directory(segments)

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
                    max_completion_tokens=MAX_COMPLETION_TOKENS,
                    messages=[
                        {
                            "role": "system",
                            "content": MEETING_ANALYSIS_PROMPT,
                        },
                        {
                            "role": "user",
                            "content": json.dumps(
                                request_payload(segments, speakers),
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
        parsed = json.loads(content)
        normalized = normalize_speaker_references(parsed, speakers)
        return Insights.model_validate_json(
            json.dumps(normalized, ensure_ascii=False),
            context={
                "allowed": allowed,
                "speaker_labels": set(speakers),
            },
        )

    except (json.JSONDecodeError, ValidationError) as error:
        raise AnalysisError("Invalid AI-generated insights") from error
