import asyncio
import json
from contextlib import suppress

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from app.config import settings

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
) -> None:

    while True:
        message = await ws.receive()

        if message["type"] == "websocket.disconnect":
            raise WebSocketDisconnect()

        if message.get("text") == "STOP":
            return

        chunk = message.get("bytes")

        if not chunk or len(chunk) != 3200:
            raise ValueError("Expected 100 ms PCM audio")

        await provider.send(chunk)


async def receive_text(
    ws: WebSocket,
    provider: ClientConnection,
) -> None:

    while True:
        event = json.loads(await provider.recv())

        kind = event["type"]

        if kind == "Termination":
            return

        if kind == "Turn":
            await ws.send_json(
                {
                    "type": "turn",
                    "id": event["turn_order"],
                    "speaker": event.get("speaker_label"),
                    "text": event["transcript"],
                    "final": event["end_of_turn"],
                }
            )


@router.websocket("/ws/live")
async def live(ws: WebSocket) -> None:

    allowed_origins = {
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }

    if ws.headers.get("origin") not in allowed_origins:
        await ws.close()
        return

    await ws.accept()

    key = settings.assemblyai_api_key

    if not key:
        await ws.close(1011, "Missing AssemblyAI key")
        return

    try:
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

                await ws.send_json({"type": "ready"})

                # Receive microphone audio and transcription

                tx = asyncio.create_task(send_audio(ws, provider))
                # events concurrently.
                rx = asyncio.create_task(receive_text(ws, provider))

                tasks = [tx, rx]

                done, _ = await asyncio.wait(
                    tasks,
                    return_when=asyncio.FIRST_COMPLETED,
                )

                if rx in done:
                    await rx
                    raise ValueError("Stream ended early")

                await tx

                terminating = True

                await provider.send(json.dumps({"type": "Terminate"}))

                # Allow final transcript events to arrive.
                await asyncio.wait_for(rx, timeout=10)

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

        await ws.close()

    except WebSocketDisconnect:
        return

    except (
        WebSocketException,
        OSError,
        ValueError,
        KeyError,
    ):
        await ws.close(
            1011,
            "Live transcription interrupted",
        )
