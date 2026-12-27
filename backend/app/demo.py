"""Public Render demo. Local dev uses app.main."""
import os

from starlette.applications import Starlette
from starlette.requests import HTTPConnection, Request
from starlette.responses import FileResponse, PlainTextResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles
from starlette.types import Receive, Scope, Send

from app.main import app as api, lifespan

origin = "https://" + os.environ["RENDER_EXTERNAL_HOSTNAME"]


async def index(request: Request):
    return FileResponse("static/index.html", headers={"Cache-Control": "no-store"})


site = Starlette(lifespan=lifespan, routes=[
    Mount("/api", app=api),
    Route("/", index),
    Route("/record", index),
    Route("/meetings/{meeting_id}", index),
    Mount("/", app=StaticFiles(directory="static", html=True)),
])


async def app(scope: Scope, receive: Receive, send: Send):
    if scope["type"] == "lifespan":
        return await site(scope, receive, send)
    conn = HTTPConnection(scope)
    if scope["type"] == "websocket":
        if conn.headers.get("origin") == origin:
            return await api(scope, receive, send)
        return await send({"type": "websocket.close", "code": 1008})

    path = scope["path"]
    if path == "/health":
        response = PlainTextResponse("ok")
    elif scope["method"] not in {"GET", "HEAD"} and conn.headers.get("origin") != origin:
        response = PlainTextResponse("Forbidden", status_code=403)
    else:
        return await site(scope, receive, send)
    await response(scope, receive, send)
