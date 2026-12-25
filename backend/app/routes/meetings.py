from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.database import Meeting

router = APIRouter(
    prefix="/meetings",
    tags=["Meetings"],
)


class MeetingResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    title: str
    source: str
    status: str
    created_at: datetime
    duration_seconds: float | None


@router.get("")
def list_meetings() -> list[MeetingResponse]:

    query = select(Meeting).order_by(Meeting.created_at.desc())

    with Session(database.engine) as db:
        return [
            MeetingResponse.model_validate(meeting) for meeting in db.scalars(query)
        ]


@router.get("/{meeting_id}")
def get_meeting(meeting_id: UUID) -> MeetingResponse:

    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)

        if meeting is None:
            raise HTTPException(
                status_code=404,
                detail="Meeting not found",
            )

        return MeetingResponse.model_validate(meeting)
