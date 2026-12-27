import asyncio
import json
from contextlib import suppress
from uuid import UUID
from anyio import CancelScope
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy.exc import SQLAlchemyError
from starlette.concurrency import run_in_threadpool
from starlette.websockets import WebSocketState
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from app.config import recording_origins, settings
from app.services.live_transcript import meeting_turn, save_turn
from app.services.recording import Recording, ResumeError
from app.services.rate_limit import websocket_limit

router = APIRouter()


URL = (
    "wss://streaming.assemblyai.com/v3/ws"
    "?sample_rate=16000"
    "&encoding=pcm_s16le"
    "&speech_model=assemblyai-stt-3-7-realtime"
    "&speaker_labels=true"
)


async def send_audio(
    ws: WebSocket,
    provider: ClientConnection,
    recording: Recording,
) -> None:
    while True:
        message = await ws.receive()

        if message["type"] == "websocket.disconnect":
            raise WebSocketDisconnect()

        if message.get("text") == "STOP":
            return

        chunk = message.get("bytes")

        if not chunk or len(chunk) != 3200:
            raise ValueError("Expected 100 ms PCM")

        await run_in_threadpool(recording.append, chunk)

        await provider.send(chunk)


async def receive_text(
    ws: WebSocket,
    provider: ClientConnection,
    recording: Recording,
) -> None:

    while True:
        event = json.loads(await provider.recv())

        kind = event["type"]

        if kind == "Termination":
            return

        if kind == "Turn":
            turn = meeting_turn(recording, event)

            # Save visible speech before sending it. Updates to the same
            # turn replace the partial text, including the final revision.
            if turn["transcript"].strip():
                await run_in_threadpool(
                    save_turn,
                    recording.id,
                    turn,
                )

            # Keep draining the provider after the browser disconnects.
            if ws.client_state == WebSocketState.DISCONNECTED:
                continue
            await ws.send_json(
                {
                    "type": "turn",
                    "id": turn["turn_order"],
                    "speaker": turn.get("speaker_label"),
                    "text": turn["transcript"],
                    "final": turn["end_of_turn"],
                }
            )


@router.websocket("/ws/live")
async def live(
    ws: WebSocket,
    meeting_id: UUID | None = None,
) -> None:
    if ws.headers.get("origin") not in recording_origins():
        await ws.close()
        return

    if websocket_limit(ws):
        await ws.close(1013, "Too many live recording connections")
        return

    await ws.accept()

    key = settings.assemblyai_api_key

    if not key:
        await ws.close(1011, "Missing AssemblyAI key")
        return

    recording: Recording | None = None
    stopped = False

    try:
        # Validate and create/resume the recording before opening a paid provider session.
        recording = await run_in_threadpool(Recording, meeting_id)

        async with connect(
            URL,
            additional_headers={"Authorization": key.get_secret_value()},
            open_timeout=10,
            close_timeout=3,
        ) as provider:
            tasks = []
            terminating = False

            try:
                begin = json.loads(
                    await asyncio.wait_for(
                        provider.recv(),
                        timeout=10,
                    )
                )

                if begin["type"] != "Begin":
                    raise ValueError("Streaming session failed")

                await ws.send_json(
                    {
                        "type": "ready",
                        "meeting_id": str(recording.id),
                        "session_id": str(recording.session_id),
                        "offset_ms": recording.offset_ms,
                        "turn_offset": recording.turn_offset,
                    }
                )
                # Receive microphone audio and transcription

                tx = asyncio.create_task(send_audio(ws, provider, recording))
                rx = asyncio.create_task(receive_text(ws, provider, recording))

                tasks = [tx, rx]

                done, _ = await asyncio.wait(
                    tasks,
                    return_when=asyncio.FIRST_COMPLETED,
                )

                if rx in done:
                    await rx
                    raise ValueError("Stream ended early")

                try:
                    await tx
                except WebSocketDisconnect:
                    # Request the last words before the session becomes resumable.
                    terminating = True
                    with suppress(WebSocketException, OSError, asyncio.TimeoutError):
                        await provider.send(json.dumps({"type": "Terminate"}))
                        await asyncio.wait_for(rx, timeout=5)
                    raise

                terminating = True

                with suppress(WebSocketException, OSError):
                    await provider.send(json.dumps({"type": "Terminate"}))

                # Allow final transcript events to arrive.
                await asyncio.wait_for(rx, timeout=10)
                stopped = True
            finally:
                for task in tasks:
                    task.cancel()

                await asyncio.gather(
                    *tasks,
                    return_exceptions=True,
                )

                if not terminating:
                    with suppress(WebSocketException, OSError):
                        await provider.send(json.dumps({"type": "Terminate"}))
        with CancelScope(shield=True):
            await run_in_threadpool(recording.finish, stopped)
        finished = recording
        recording = None
        if not finished.frames:
            await ws.close(1008, "No audio was recorded")
            return
        await ws.send_json({"type": "saved", "meeting_id": str(finished.id)})
        await ws.close()

    except ResumeError:
        await ws.close(
            code=1008,
            reason="Meeting cannot be resumed",
        )
        return

    except WebSocketDisconnect:
        return

    except (
        WebSocketException,
        SQLAlchemyError,
        OSError,
        asyncio.TimeoutError,
        ValueError,
        KeyError,
    ):
        await ws.close(
            1011,
            "Live transcription interrupted",
        )
    finally:
        if recording is not None:
            with CancelScope(shield=True):
                await run_in_threadpool(
                    recording.finish,
                    stopped,
                )
