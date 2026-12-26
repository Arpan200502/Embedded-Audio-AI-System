import threading
import time
from collections import defaultdict
from fastapi import HTTPException
from starlette.websockets import WebSocket

from app.config import settings


lock = threading.Lock()
hits: dict[tuple[str, str], list[float]] = defaultdict(list)


def check(key: str, operation: str, limit: int) -> str | None:
    now = time.monotonic()
    cutoff = now - settings.rate_limit_window_seconds
    identity = (operation, key)
    with lock:
        recent = [timestamp for timestamp in hits[identity] if timestamp > cutoff]
        if len(recent) >= limit:
            retry = max(1, int(recent[0] + settings.rate_limit_window_seconds - now))
            hits[identity] = recent
            return str(retry)
        recent.append(now)
        hits[identity] = recent

        stale_keys = [
            item for item, timestamps in hits.items()
            if not timestamps or timestamps[-1] <= cutoff
        ]
        for item in stale_keys:
            hits.pop(item, None)
    return None


def enforce(key: str, operation: str, limit: int) -> None:
    retry = check(key, operation, limit)
    if retry:
        raise HTTPException(
            429,
            "Rate limit reached",
            headers={"Retry-After": retry},
        )


def websocket_limit(ws: WebSocket) -> bool:
    retry = check(ws.client.host if ws.client else "unknown", "websocket", settings.websocket_rate_limit)
    return retry is not None
