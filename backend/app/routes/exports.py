import csv
import io
import json
from uuid import UUID

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.database import Meeting, MeetingAnalysis, Task
from app.routes.transcripts import get_transcript

router = APIRouter(prefix="/meetings", tags=["Exports"])


def safe_filename(title: str) -> str:
    name = "".join(
        char if char.isalnum() or char in " -_" else "_"
        for char in title
    ).strip(" .")
    return (name or "meeting")[:100]


def csv_cell(value: object) -> str:
    text = "" if value is None else str(value)
    if text.startswith(("=", "+", "-", "@")):
        text = "'" + text
    return text


@router.get("/{meeting_id}/export")
def export_meeting(
    meeting_id: UUID,
    format: str = "markdown",
    include_summary: bool = True,
    include_tasks: bool = True,
    include_decisions: bool = True,
    include_risks: bool = True,
    include_questions: bool = True,
    include_transcript: bool = True,
) -> Response:
    with Session(database.engine) as db:
        meeting = db.get(Meeting, meeting_id)
        if not meeting:
            raise HTTPException(404, "Meeting not found")
        tasks = list(db.scalars(
            select(Task).where(Task.meeting_id == meeting_id)
        ).all())
        analysis_row = db.get(MeetingAnalysis, meeting_id)

    analysis = None
    if analysis_row:
        try:
            analysis = json.loads(analysis_row.result)
        except json.JSONDecodeError:
            analysis = None

    try:
        transcript = get_transcript(meeting_id)
    except HTTPException:
        transcript = None

    filename = safe_filename(meeting.title)

    if format == "csv":
        output = io.StringIO(newline="")
        writer = csv.writer(output)
        writer.writerow(["Task", "Assignee", "Due", "Priority", "Completed", "Evidence"])
        if include_tasks:
            for task in tasks:
                writer.writerow([
                    csv_cell(task.text),
                    csv_cell(task.assignee),
                    csv_cell(task.due),
                    csv_cell(task.priority),
                    "Yes" if task.completed else "No",
                    ",".join(str(ref) for ref in (task.evidence or [])),
                ])
        return Response(
            content=output.getvalue().encode("utf-8-sig"),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}.csv"'},
        )

    if format == "json":
        payload = {
            "title": meeting.title,
            "date": meeting.created_at,
            "duration_seconds": meeting.duration_seconds,
            "tasks": [
                {
                    "text": task.text,
                    "assignee": task.assignee,
                    "due": task.due,
                    "due_date": task.due_date,
                    "priority": task.priority,
                    "completed": task.completed,
                    "evidence": task.evidence or [],
                }
                for task in tasks
            ] if include_tasks else [],
            "analysis": analysis if include_summary or include_decisions or include_risks or include_questions else None,
            "transcript": (
                [
                    {
                        "id": str(segment.id),
                        "label": segment.label,
                        "speaker": segment.speaker,
                        "confirmed": segment.confirmed,
                        "start": segment.start,
                        "end": segment.end,
                        "text": segment.text,
                        "confidence": segment.confidence,
                        "edited": segment.edited,
                        "original_text": segment.original_text,
                        "original_speaker": segment.original_speaker,
                        "has_timing": segment.has_timing,
                        "original_words": [
                            word.model_dump()
                            for word in segment.original_words
                        ],
                    }
                    for segment in transcript.segments
                ]
                if transcript and include_transcript
                else []
            ),
        }
        return Response(
            content=json.dumps(payload, ensure_ascii=False, indent=2),
            media_type="application/json",
            headers={"Content-Disposition": f'attachment; filename="{filename}.json"'},
        )

    if format not in {"markdown", "txt"}:
        if format == "pdf":
            raise HTTPException(
                400,
                "PDF export is not available; use browser print functionality",
            )
        raise HTTPException(422, "Unsupported export format")

    lines = [f"# {meeting.title}", "", f"Date: {meeting.created_at}", f"Duration: {meeting.duration_seconds or 0} seconds"]
    if analysis and include_summary:
        lines.extend(["", "## Executive summary"])
        for item in analysis.get("summary", []):
            lines.append(f"- {item.get('topic', '')}: {item.get('text', '')}")
    if include_tasks:
        lines.extend(["", "## Action items"])
        for task in tasks:
            state = "[x]" if task.completed else "[ ]"
            lines.append(f"- {state} {task.text} - {task.assignee} - {task.priority} - {task.due or 'No deadline'}")
    if analysis and include_decisions:
        lines.extend(["", "## Decisions"])
        for item in analysis.get("decisions", []):
            lines.append(f"- {item.get('text', '')}")
            for alternative in item.get("alternatives", []):
                lines.append(f"  - Alternative: {alternative.get('text', '')}")
    if analysis and include_risks:
        lines.extend(["", "## Risks"])
        for item in analysis.get("risks", []):
            lines.append(f"- {item.get('text', '')}")
    if analysis and include_questions:
        lines.extend(["", "## Questions"])
        for item in analysis.get("questions", []):
            lines.append(f"- {item.get('text', '')}")
    if transcript and include_transcript:
        lines.extend(["", "## Transcript"])
        for segment in transcript.segments:
            speaker = segment.speaker or "Unknown speaker"
            lines.append(f"[{segment.start / 1000:.1f}] {speaker}: {segment.text}")

    content = "\n".join(lines)
    media_type = "text/markdown; charset=utf-8" if format == "markdown" else "text/plain; charset=utf-8"
    suffix = "md" if format == "markdown" else "txt"
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}.{suffix}"'},
    )
