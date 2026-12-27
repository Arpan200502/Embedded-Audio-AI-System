import json
from statistics import fmean
from uuid import UUID, uuid5

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.database import LiveTurn, Meeting
from app.schemas.transcript import Result, Segment
from app.services.recording import Recording


def meeting_turn(
    recording: Recording,
    event: dict,
) -> dict:
    turn = event.copy()

    turn["session_id"] = str(recording.session_id)

    # Maintain continuous turn numbering.
    turn["turn_order"] = recording.turn_offset + event["turn_order"]

    # Speaker identities can change after reconnection.
    speaker = event.get("speaker_label")

    if speaker and recording.sequence > 1:
        turn["speaker_label"] = f"{speaker} (session {recording.sequence})"

    # A partial turn can be the last available speech after a disconnect.
    if event.get("words"):
        turn["words"] = [
            {
                **word,
                "start": word["start"] + recording.offset_ms,
                "end": word["end"] + recording.offset_ms,
            }
            for word in event.get("words") or []
        ]

    return turn


def save_turn(meeting_id: UUID, event: dict) -> None:
    with Session(database.engine) as db, db.begin():
        db.merge(
            LiveTurn(
                meeting_id=meeting_id,
                turn_order=event["turn_order"],
                payload=json.dumps(event),
            )
        )


def read_live(db: Session, meeting: Meeting) -> Result:
    query = (
        select(LiveTurn)
        .where(LiveTurn.meeting_id == meeting.id)
        .order_by(LiveTurn.turn_order)
    )

    texts = []
    segments = []

    for row in db.scalars(query):
        event = json.loads(row.payload)

        text = event["transcript"].strip()

        texts.append(text)

        words = event.get("words") or []

        if not words:
            segments.append(
                Segment(
                    id=uuid5(meeting.id, str(row.turn_order)),
                    speaker=event.get("speaker_label"),
                    text=text,
                    start=0,
                    end=0,
                    words=[],
                    confidence=None,
                    has_timing=False,
                )
            )
            continue

        scores = [
            word["confidence"] for word in words if word.get("confidence") is not None
        ]

        confidence = fmean(scores) if scores else None

        segments.append(
            Segment(
                id=uuid5(meeting.id, str(row.turn_order)),
                speaker=event.get("speaker_label"),
                text=text,
                start=words[0]["start"],
                end=words[-1]["end"],
                words=words,
                confidence=confidence,
            )
        )

    status = {
        "recording": "processing",
        "recorded": "completed",
    }.get(meeting.status, "interrupted")

    return Result(
        status=status,
        text=" ".join(texts),
        segments=segments,
    )
