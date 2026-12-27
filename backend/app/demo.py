"""Single-process, password-protected Render demo. Local dev uses app.main."""
import os
import secrets

from starlette.applications import Starlette
from starlette.requests import HTTPConnection, Request
from starlette.responses import FileResponse, HTMLResponse, PlainTextResponse, RedirectResponse
from starlette.routing import Mount, Route
from starlette.staticfiles import StaticFiles
from starlette.types import Receive, Scope, Send

from app.main import app as api, lifespan

password = os.environ["VOX_DEMO_PASSWORD"].encode()
if len(password) < 16:
    raise RuntimeError("Set VOX_DEMO_PASSWORD to a random value of at least 16 characters")
origin = "https://" + os.environ["RENDER_EXTERNAL_HOSTNAME"]
session = secrets.token_urlsafe(32)
cookie = "__Host-vox"
login = """<!doctype html><meta name="viewport" content="width=device-width">
<title>Vox | Private demo</title>
<style>body{background:#101929;color:white;font:18px system-ui;margin:15vh auto;padding:24px;max-width:380px}
input,button{display:block;padding:12px;margin:12px 0;border:0;border-radius:8px;font:inherit;width:100%;box-sizing:border-box}
button{background:#93c5fd;cursor:pointer}</style>
<h1>Project Vox</h1><form method="post" action="/login">
<label>Demo password<input type="password" name="password" required></label>
<button>Open workspace</button></form>"""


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
    authenticated = secrets.compare_digest(conn.cookies.get(cookie, "").encode(), session.encode())
    if scope["type"] == "websocket":
        if authenticated and conn.headers.get("origin") == origin:
            return await api(scope, receive, send)
        return await send({"type": "websocket.close", "code": 1008})

    path = scope["path"]
    if path == "/health":
        response = PlainTextResponse("ok")
    elif scope["method"] not in {"GET", "HEAD"} and conn.headers.get("origin") != origin:
        response = PlainTextResponse("Forbidden", status_code=403)
    elif path == "/login" and scope["method"] == "POST":
        form = await Request(scope, receive).form()
        if secrets.compare_digest(str(form.get("password", "")).encode(), password):
            response = RedirectResponse("/", status_code=303)
            response.set_cookie(cookie, session, secure=True, httponly=True, samesite="strict")
        else:
            response = HTMLResponse(login + "<p>Incorrect password.</p>", status_code=401)
    elif authenticated:
        return await site(scope, receive, send)
    elif path.startswith("/api"):
        response = PlainTextResponse("Sign in again", status_code=401)
    else:
        response = HTMLResponse(login, headers={"Cache-Control": "no-store"})
    await response(scope, receive, send)
