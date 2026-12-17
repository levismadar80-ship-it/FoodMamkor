"""No database statement runs on the event loop's thread (MEH-4715).

Production runs ONE uvicorn process. A sync SQLAlchemy call made inside an
``async def`` route runs on the event loop, so every other request waits for
it; and if the connection pool is empty, the first query waits up to
``pool_timeout`` (30 s) on the loop and the whole service freezes, health
checks included. FastAPI's own guidance: blocking code goes in a plain
``def`` route (FastAPI runs it in a thread pool), or through
``run_in_threadpool`` from an ``async def`` one.

Ruff's ASYNC rules cannot see this (a Session call looks like any method
call), so the suite checks it at run time: a ``before_cursor_execute``
listener on the app's engine fails any statement executed on a thread that
has a running event loop. TestClient runs the app on such a thread, so every
existing route test now exercises the rule for the routes it reaches.

``ALLOWED_ON_LOOP`` lists the functions that still do it, each with its
reason. The list only shrinks.
"""

from __future__ import annotations

import asyncio
import sys

from sqlalchemy import event

# (module, function) of a frame on the stack that makes a statement on the
# loop allowed. Each entry is a known remaining case, fixed in a later chunk.
ALLOWED_ON_LOOP: dict[tuple[str, str], str] = {
    # App start-up: runs once, before any request is served.
    ("app.startup", "lifespan"): "start-up work, before the first request",
    # MEH-4715 chunk B (RED, auth): these wait for Sapir's go.
    ("app.routers.auth", "register"): "MEH-4715 chunk B",
    ("app.routers.auth", "reset_password"): "MEH-4715 chunk B",
    ("app.routers.auth_register_producer", "register_producer"): "MEH-4715 chunk B",
    ("app.routers.producer_owner_invite", "accept_owner_invite"): "MEH-4715 chunk B",
    ("app.routers.oauth", "oauth_token"): "MEH-4715 chunk B",
    ("app.routers.oauth", "oauth_revoke"): "MEH-4715 chunk B",
    ("app.routers.users_me", "change_password"): "MEH-4715 chunk B",
}


class DbOnEventLoop(AssertionError):
    pass


def _on_loop_thread() -> bool:
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return False
    return True


def _allowed_frame() -> str | None:
    frame = sys._getframe(2)
    while frame is not None:
        key = (frame.f_globals.get("__name__", ""), frame.f_code.co_name)
        if key in ALLOWED_ON_LOOP:
            return f"{key[0]}.{key[1]}"
        frame = frame.f_back
    return None


def _caller() -> str:
    """The first app frame that is not SQLAlchemy, for the failure message."""
    frame = sys._getframe(2)
    while frame is not None:
        mod = frame.f_globals.get("__name__", "")
        if mod.startswith("app."):
            return f"{mod}.{frame.f_code.co_name}:{frame.f_lineno}"
        frame = frame.f_back
    return "<unknown>"


def check_statement(*_args) -> None:
    if not _on_loop_thread() or _allowed_frame():
        return
    raise DbOnEventLoop(
        "A database statement ran on the event loop's thread "
        f"(from {_caller()}). In an `async def` route, run the database "
        "work through `await run_in_threadpool(...)`, or make the route a "
        "plain `def` (MEH-4715, tests/_db_loop_guard.py)."
    )


def install(engine) -> None:
    if not event.contains(engine, "before_cursor_execute", check_statement):
        event.listen(engine, "before_cursor_execute", check_statement)
