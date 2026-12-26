import re

from app.schemas.insights import NameSuggestion, SpeakerStats
from app.schemas.transcript import Result


def summarize_speakers(
    transcript: Result,
    suggestions: list[NameSuggestion],
) -> list[SpeakerStats]:

    groups: dict[str | None, SpeakerStats] = {}

    total = 0

    # Aggregate speaking duration in one pass.
    for item in transcript.segments:
        if not item.has_timing:
            continue

        label = item.label

        if label not in groups:
            groups[label] = SpeakerStats(
                label=label,
                name=item.speaker,
            )

        row = groups[label]

        duration = max(0, item.end - item.start)

        row.duration_ms += duration
        row.segments += 1

        total += duration

    # Calculate participation relative to attributed segment time.
    for row in groups.values():
        if total:
            row.percentage = round(
                100 * row.duration_ms / total,
                1,
            )

    for candidate in suggestions:
        # Reject hallucinated transcript references.
        if not 1 <= candidate.segment <= len(transcript.segments):
            continue

        item = transcript.segments[candidate.segment - 1]

        if not item.label or item.confirmed:
            continue

        # Require an explicit introduction in the supporting text.
        pattern = (
            rf"\b(?:my name is|i am|i['’]m|मेरा नाम)"
            rf"\s+{re.escape(candidate.name)}(?!\w)"
        )

        if re.search(pattern, item.text, re.IGNORECASE):
            groups[item.label].suggestion = candidate

    return list(groups.values())
