import json
from uuid import UUID, uuid5
from statistics import fmean
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.database import LiveTurn, Meeting
from app.schemas.transcript import Result, Segment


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
            continue

        scores = [
        word["confidence"]
        for word in words
        if word.get("confidence") is not None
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
