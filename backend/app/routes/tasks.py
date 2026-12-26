from datetime import UTC, date, datetime
from uuid import UUID, uuid4

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import database
from app.database import Meeting, MeetingAnalysis, Task, TaskInitialization, TaskSuggestion
from app.schemas.task import TaskCreate, TaskInput, TaskPatch, TaskView
from app.routes.transcripts import get_transcript

router = APIRouter(
    prefix="/meetings/{meeting_id}/tasks",
    tags=["Tasks"],
)
global_router = APIRouter(prefix="/tasks", tags=["Tasks"])


class GlobalTask(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    meeting_id: UUID
    meeting_title: str
    text: str
    assignee: str
    assignee_label: str | None
    due: str | None
    due_date: str | None
    priority: str
    completed: bool
    evidence: list[int]
    origin: str
    created_at: str | None
    updated_at: str | None


def validate_evidence(meeting_id: UUID, evidence: list[int]) -> None:
    result = get_transcript(meeting_id)
    allowed = len(result.segments)
    if len(evidence) != len(set(evidence)):
        raise HTTPException(422, "Evidence references must be unique")
    if any(ref < 1 or ref > allowed for ref in evidence):
        raise HTTPException(422, "Evidence reference is outside the transcript")


def find_task(
    db: Session,
    meeting_id: UUID,
    task_id: UUID,
) -> Task:
    row = db.get(Task, task_id)

    # Prevent modifying a task belonging to another meeting.
    if not row or row.meeting_id != meeting_id:
        raise HTTPException(404, "Task not found")

    return row


@router.get("")
def list_tasks(meeting_id: UUID) -> list[TaskView]:

    with Session(database.engine) as db:
        if not db.get(Meeting, meeting_id):
            raise HTTPException(404, "Meeting not found")

        rows = db.scalars(select(Task).where(Task.meeting_id == meeting_id))

        return [TaskView.model_validate(row) for row in rows]


@router.patch("/{task_id}")
def patch_task(
    meeting_id: UUID,
    task_id: UUID,
    data: TaskPatch,
) -> TaskView:
    if not data.model_fields_set:
        raise HTTPException(422, "Supply at least one field")
    if data.evidence is not None:
        validate_evidence(meeting_id, data.evidence)

    with Session(database.engine) as db, db.begin():
        row = find_task(db, meeting_id, task_id)
        updates = data.model_dump(exclude_unset=True)
        if "due_date" in updates:
            updates["due_date"] = (
                updates["due_date"].isoformat()
                if updates["due_date"] is not None
                else None
            )
        for key, value in updates.items():
            setattr(row, key, value)
        row.manually_modified = True
        row.updated_at = datetime.now(UTC).isoformat()
        db.flush()
        return TaskView.model_validate(row)


@router.post("", status_code=201)
def create_task(
    meeting_id: UUID,
    data: TaskCreate,
) -> TaskView:
    evidence = list(data.evidence)
    if data.segment_id:
        result = get_transcript(meeting_id)
        indexes = [
            index
            for index, segment in enumerate(result.segments, start=1)
            if segment.id == data.segment_id
        ]
        if not indexes:
            raise HTTPException(422, "Selected segment not found")
        evidence = [indexes[0]]
    validate_evidence(meeting_id, evidence)
    now = datetime.now(UTC).isoformat()
    values = data.model_dump(exclude={"segment_id"})
    values["evidence"] = evidence
    if data.segment_id:
        values["origin"] = "transcript"
    if values["due_date"] is not None:
        values["due_date"] = values["due_date"].isoformat()
    with Session(database.engine) as db, db.begin():
        if not db.get(Meeting, meeting_id):
            raise HTTPException(404, "Meeting not found")

        row = Task(
            meeting_id=meeting_id,
            **values,
            created_at=now,
            updated_at=now,
        )

        db.add(row)
        db.flush()

        return TaskView.model_validate(row)


@router.put("/{task_id}")
def replace_task(
    meeting_id: UUID,
    task_id: UUID,
    data: TaskInput,
) -> TaskView:

    validate_evidence(meeting_id, data.evidence)
    with Session(database.engine) as db, db.begin():
        row = find_task(db, meeting_id, task_id)

        # Update only fields permitted by the input schema.
        updates = data.model_dump()
        if updates["due_date"] is not None:
            updates["due_date"] = updates["due_date"].isoformat()
        for key, value in updates.items():
            setattr(row, key, value)
        row.manually_modified = True
        row.updated_at = datetime.now(UTC).isoformat()

        return TaskView.model_validate(row)


@router.delete("/{task_id}", status_code=204)
def delete_task(
    meeting_id: UUID,
    task_id: UUID,
) -> None:

    with Session(database.engine) as db, db.begin():
        row = find_task(db, meeting_id, task_id)
        db.add(
            TaskSuggestion(
                id=uuid4(),
                meeting_id=meeting_id,
                revision="deleted",
                text=row.text,
                assignee=row.assignee,
                assignee_label=row.assignee_label,
                due=row.due,
                due_date=row.due_date,
                priority=row.priority,
                evidence=row.evidence or [],
                status="dismissed",
                created_at=datetime.now(UTC).isoformat(),
            )
        )
        db.delete(row)


@router.post("/import-legacy")
def import_legacy_tasks(meeting_id: UUID) -> list[TaskView]:
    with Session(database.engine) as db, db.begin():
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        initialized = db.get(TaskInitialization, meeting_id)
        if initialized:
            raise HTTPException(409, "Legacy tasks already initialized")
        existing = list(db.scalars(
            select(Task).where(Task.meeting_id == meeting_id)
        ).all())
        if existing:
            raise HTTPException(
                409,
                "Meeting already has editable tasks; use analysis suggestions",
            )
        analysis = db.get(MeetingAnalysis, meeting_id)
        if not analysis:
            raise HTTPException(404, "No saved analysis to import")
        try:
            import json
            data = json.loads(analysis.result)
            actions = data.get("actions", [])
        except json.JSONDecodeError as error:
            raise HTTPException(422, "Saved analysis is unreadable") from error

        now = datetime.now(UTC).isoformat()
        rows = []
        seen = set()
        for action in actions:
            text = str(action.get("text", "")).strip()
            if not text or text.lower() in seen:
                continue
            seen.add(text.lower())
            evidence = action.get("evidence", [])
            if not isinstance(evidence, list):
                evidence = []
            row = Task(
                meeting_id=meeting_id,
                text=text,
                assignee=str(action.get("assignee", "Unassigned")),
                assignee_label=action.get("assignee_label"),
                due=action.get("due"),
                due_date=None,
                priority=action.get("priority", "Medium"),
                completed=False,
                evidence=[ref for ref in evidence if isinstance(ref, int)],
                origin="ai",
                created_at=now,
                updated_at=now,
            )
            db.add(row)
            rows.append(row)
        db.add(
            TaskInitialization(
                meeting_id=meeting_id,
                revision="legacy",
                created_at=now,
            )
        )
        db.flush()
        return [TaskView.model_validate(row) for row in rows]


@global_router.get("")
def global_tasks(
    meeting_id: UUID | None = None,
    completed: bool | None = None,
    assignee: str | None = None,
    priority: str | None = None,
    search: str | None = None,
    overdue: bool | None = None,
    sort: str = "created_at",
) -> list[GlobalTask]:
    with Session(database.engine) as db:
        query = select(Task, Meeting).join(Meeting, Meeting.id == Task.meeting_id)
        if meeting_id is not None:
            query = query.where(Task.meeting_id == meeting_id)
        if completed is not None:
            query = query.where(Task.completed == completed)
        if assignee is not None:
            query = query.where(Task.assignee == assignee)
        if priority is not None:
            if priority not in {"High", "Medium", "Low"}:
                raise HTTPException(422, "Invalid priority")
            query = query.where(Task.priority == priority)
        if search:
            term = f"%{search.strip()}%"
            query = query.where(Task.text.like(term))
        if overdue is True:
            today = date.today().isoformat()
            query = query.where(
                Task.completed.is_(False),
                Task.due_date.is_not(None),
                Task.due_date < today,
            )

        if sort == "priority":
            rank = func.case(
                (Task.priority == "High", 1),
                (Task.priority == "Medium", 2),
                else_=3,
            )
            query = query.order_by(rank, Task.created_at.desc())
        elif sort == "due_date":
            query = query.order_by(Task.due_date.asc())
        elif sort == "created_at":
            query = query.order_by(Task.created_at.desc())
        else:
            raise HTTPException(422, "Invalid sort")

        rows = db.execute(query).all()
        return [
            GlobalTask(
                id=task.id,
                meeting_id=task.meeting_id,
                meeting_title=meeting.title,
                text=task.text,
                assignee=task.assignee,
                assignee_label=task.assignee_label,
                due=task.due,
                due_date=task.due_date,
                priority=task.priority,
                completed=task.completed,
                evidence=task.evidence or [],
                origin=task.origin or "manual",
                created_at=task.created_at,
                updated_at=task.updated_at,
            )
            for task, meeting in rows
        ]


@global_router.get("/stats")
def global_task_stats() -> dict[str, int]:
    today = date.today().isoformat()
    with Session(database.engine) as db:
        total = db.scalar(select(func.count()).select_from(Task)) or 0
        completed = db.scalar(
            select(func.count()).select_from(Task).where(Task.completed.is_(True))
        ) or 0
        overdue = db.scalar(
            select(func.count())
            .select_from(Task)
            .where(
                Task.completed.is_(False),
                Task.due_date.is_not(None),
                Task.due_date < today,
            )
        ) or 0
        return {
            "total": total,
            "completed": completed,
            "pending": total - completed,
            "overdue": overdue,
        }
