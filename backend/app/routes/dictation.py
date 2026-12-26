"""Short, ephemeral microphone sessions for Ask Vox. No meeting or file writes."""
import asyncio
import json
from contextlib import suppress

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from app.config import settings
from app.services.rate_limit import check

router = APIRouter()
URL = (
    "wss://streaming.assemblyai.com/v3/ws"
    "?sample_rate=16000&encoding=pcm_s16le"
    "&speech_model=assemblyai-stt-3-7-realtime"
)


async def send_question(ws: WebSocket, provider: ClientConnection) -> None:
    # The shared worklet emits 100 ms of mono PCM per frame.
    for _ in range(610):
        message = await asyncio.wait_for(ws.receive(), timeout=8)
        if message["type"] == "websocket.disconnect":
            raise WebSocketDisconnect()
        if message.get("text") == "STOP":
            return
        frame = message.get("bytes")
        if not frame or len(frame) != 3200:
            raise ValueError("Invalid dictation audio")
        await provider.send(frame)


async def receive_question(ws: WebSocket, provider: ClientConnection) -> None:
    while True:
        event = json.loads(await provider.recv())
        if event["type"] == "Termination":
            return
        if event["type"] == "Turn":
            await ws.send_json({
                "type": "turn",
                "id": event["turn_order"],
                "text": event["transcript"],
            })
        elif event["type"] == "Error":
            raise ValueError("Dictation failed")


@router.websocket("/ws/ask")
async def dictate(ws: WebSocket) -> None:
    if ws.headers.get("origin") not in {"http://localhost:5173", "http://127.0.0.1:5173"}:
        await ws.close()
        return
    await ws.accept()
    key = settings.assemblyai_api_key
    if not key:
        await ws.close(1011, "Configure AssemblyAI to use dictation.")
        return
    if check(ws.client.host if ws.client else "unknown", "dictation", settings.websocket_rate_limit):
        await ws.close(1013, "Too many dictation attempts. Try again shortly.")
        return
    try:
        async with connect(
            URL, additional_headers={"Authorization": key.get_secret_value()},
            open_timeout=10, close_timeout=3,
        ) as provider:
            tasks = []
            terminated = False
            try:
                begin = json.loads(await asyncio.wait_for(provider.recv(), timeout=10))
                if begin["type"] != "Begin":
                    raise ValueError("Dictation could not start")
                await ws.send_json({"type": "ready"})
                sender = asyncio.create_task(send_question(ws, provider))
                receiver = asyncio.create_task(receive_question(ws, provider))
                tasks = [sender, receiver]
                done, _ = await asyncio.wait(tasks, timeout=65, return_when=asyncio.FIRST_COMPLETED)
                if receiver in done:
                    await receiver
                    raise ValueError("Dictation ended early")
                if sender not in done:
                    raise TimeoutError()
                await sender
                await provider.send(json.dumps({"type": "Terminate"}))
                terminated = True
                await asyncio.wait_for(receiver, timeout=10)
                await ws.send_json({"type": "done"})
            finally:
                for task in tasks:
                    task.cancel()
                await asyncio.gather(*tasks, return_exceptions=True)
                if not terminated:
                    with suppress(WebSocketException, OSError):
                        await provider.send(json.dumps({"type": "Terminate"}))
        await ws.close()
    except WebSocketDisconnect:
        return
    except (WebSocketException, OSError, ValueError, KeyError, TypeError, TimeoutError):
        with suppress(RuntimeError, WebSocketDisconnect):
            await ws.close(1011, "AssemblyAI dictation interrupted. Try again.")
