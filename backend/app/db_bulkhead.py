"""
Module:   db_bulkhead
Purpose:  Keep the server answering under a burst: at most N requests run
          inside the app at once; the rest wait in a cheap event-loop queue,
          and one that waits too long gets 503 + Retry-After instead of
          hanging.
Touches:  nothing (pure ASGI; no DB, no threads).
Does NOT: rate-limit per visitor — that is slowapi (rate_limit.py). Its
          limits are per-route decorators, so a 429 is decided INSIDE this
          gate (it is fast, the slot is held for microseconds).
Related:  database.py:48-49 (pool size), database.py:119 (_release_session),
          fastapi/routing.py:338 (sync response validation in the threadpool),
          middleware.py install_middlewares (position).
History:  MEH-2955 (creation — local load test 11/11: 60+ concurrent requests
          froze the process until DB_POOL_TIMEOUT, and never recovered while
          traffic kept arriving); MEH-3297 (body read before the slot, with a
          deadline and a size cap — a slow body no longer holds a slot);
          incident 07/12/2026 (MCP calls that never finished filled every
          slot: an MCP cap and an MCP deadline, see MCP_PATH); MEH-4900 (the
          AI chat has places of its own too).

Why a gate and not a bigger pool: sync endpoints and their response
validation share anyio's default threadpool (40 tokens). In a burst every
token ends up held by a thread blocked in ``Pool.connect``, while requests
that already hold a connection wait for a token to validate their response —
which they must finish before the connection goes back (MEH-2886 releases it
only after the response). A bigger pool only moves the threshold: measured,
pool 30+10 still froze on a 200-request burst. Capping requests in flight at
min(pool, tokens) makes the cycle impossible: every admitted request can get
both a connection and a token.

Each admitted request holds its slot until its BackgroundTasks finish (they
run inside the response call). That is conservative — a slow email or the
signup risk score (an Anthropic call) keeps a slot — and is the price of the
guarantee.

Headroom: the gate admits pool total minus POOL_HEADROOM, because a few
connections are taken outside it — APScheduler jobs (startup.py) and the one
inline path that opens a second session inside a request
(services/whatsapp.py _persist_outbound). Without headroom those make an
admitted request wait up to DB_POOL_TIMEOUT for a connection.
"""

import asyncio
import json
import logging

import anyio.to_thread
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.body_limit import MAX_BODY_BYTES

log = logging.getLogger(__name__)

# MEH-2955: how long a request may wait for a slot before it is shed. Long
# enough to ride out a burst (a slot frees every few ms at normal latency),
# short enough that the visitor gets an answer instead of a hang.
WAIT_SECONDS = 10.0
RETRY_AFTER_SECONDS = 2
BUSY_DETAIL = "האתר עמוס כרגע. נסו שוב בעוד רגע."
# An MCP call cut at its deadline was already running, and its thread goes on:
# the change may be saved. «Busy, try again» made the app do it twice.
CUT_OFF_DETAIL = "הפעולה ארכה יותר מדי. ייתכן שהשינוי נשמר: בדקו לפני שמנסים שוב."

# Connections reserved for users outside the gate (module docstring).
POOL_HEADROOM = 2

# MEH-3297: a request body is read before the request may take a slot.
# - BODY_IDLE_SECONDS: longest gap between two body chunks (a stalled client).
# - BODY_TOTAL_SECONDS: longest whole read. Generous on purpose: a 5 MB upload
#   (upload.py MAX_FILE_SIZE) in 300 s needs ~140 kbit/s, a weak 3G uplink. A
#   trickle holds no slot, so a long deadline costs only a coroutine.
# - MAX_BUFFERED_BODY: per request. NOT a number of its own — it is
#   `body_limit.MAX_BODY_BYTES`, the one owner of "how big may a body be"
#   (MEH-3374, which landed on staging while this branch was open). Install
#   order makes that the only possible answer: `install_middlewares` adds
#   BodySizeLimitMiddleware AFTER DbBulkheadMiddleware and Starlette wraps in
#   reverse, so the 6 MB cap sits OUTSIDE this gate and always replies first.
#   A second constant here would be unreachable by construction and would
#   drift from it — the MEH-271 two-parallel-mechanisms smell. The 413 below
#   is therefore defence in depth, for the day that order changes.
# - BUFFER_BUDGET: all bodies buffered at once. Before MEH-3297 at most `limit`
#   bodies were read (inside slots); outside the gate nothing else bounds the
#   count, so without this many fast large posts could exhaust RAM. Over
#   budget answers like a full gate: 503 + Retry-After.
# - FREE_BODY_BYTES: the first part of every body is never charged to the
#   budget, so a few large uploads held open near BODY_TOTAL_SECONDS can fill
#   the budget for uploads only — login, register and every small JSON POST
#   still get in. uvicorn already buffers this much per connection before it
#   pauses reading (its flow-control high-water mark), so it adds no new kind
#   of memory use.
BODY_IDLE_SECONDS = 15.0
BODY_TOTAL_SECONDS = 300.0
MAX_BUFFERED_BODY = MAX_BODY_BYTES
BUFFER_BUDGET = 64 * 1024 * 1024
FREE_BODY_BYTES = 64 * 1024
BODY_TIMEOUT_DETAIL = "הבקשה הגיעה לאט מדי. נסו שוב."
BODY_TOO_LARGE_DETAIL = "הבקשה גדולה מדי."

# Only the DB-free probes bypass the gate (MEH-2955). DO NOT add
# /health/readiness: it is sync and opens a DB connection, so an ungated
# burst of it re-creates the deadlock this gate exists to prevent.
_BYPASS_PATHS = frozenset({"/health", "/health/liveness"})

# Incident 07/12/2026: on production every POST /api/mcp hung until the client
# gave up (40 s and more, measured), each one holding a slot. A dozen AI
# clients at once filled the gate and the whole site answered BUSY_DETAIL
# (Railway log: ClientDisconnect inside the MCP SDK's request.body()). Whatever
# makes one MCP call hang, MCP may never take the site down with it:
# - MCP_MAX_IN_FLIGHT: MCP calls inside the gate at once. One more waits for an
#   MCP place, never for a gate slot, so it never queues ahead of a visitor.
# - MCP_WAIT_SECONDS (MEH-4560): how long that wait may last before the call is
#   shed (503). An AI assistant sends its tool calls in parallel; shed at once,
#   6 of 9 parallel searches answered 503 in ~26 ms on production 10/12. While
#   calls hang (07/12), the extra ones still get 503, a few seconds later.
# - MCP_MAX_WAITING: calls allowed to wait at once. /mcp is anonymous and was
#   the 07/12 vector, so a flood is shed at once, never held open (a burst of
#   9 from one assistant still fits).
# - MCP_DEADLINE_SECONDS: an MCP call still running after this is cancelled
#   and its slot freed. A tool call is one catalog read or one owner save,
#   normally well under a second (a save's AI text review has its own 10 s
#   timeout; its after-work, pings and alerts, runs in the tool's thread
#   right after the commit, which the cancel waits for rather than cuts). Not a hard bound on threads: a tool handler's thread is awaited
#   by the SDK's task group before the cancel completes, and the owner /
#   customer token lookup (run_in_threadpool) can outlive it, bounded by
#   STATEMENT_TIMEOUT_MS and capped at MCP_MAX_IN_FLIGHT at a time.
# DO NOT drop either to "fix" an MCP timeout: find why the call hangs.
# The public directory only reads, so there a cut-off call may simply run again.
_READ_ONLY_MCP = ("/mcp", "/mcp/")
MCP_PATH = "/mcp"  # and every route under it: /mcp/owner, /mcp/customer, any new one
MCP_MAX_IN_FLIGHT = 3
MCP_WAIT_SECONDS = 3.0
MCP_MAX_WAITING = 16
MCP_DEADLINE_SECONDS = 20.0

# MEH-4900: a chat answer is a few model calls in a row, 10-30 s in one slot, so
# a dozen at once would hold the whole gate. Like MCP, chat has places of its
# own and waits for one of them, never for a visitor's slot. No deadline: the
# calls run in a thread a cancel cannot stop, and each has its own timeout.
# Only the open chat: an owner's assistant (/chat/owner) is behind a sign-in and
# per-business counts, and must not wait for visitors' answers.
AI_CHAT_PATH = "/chat"
AI_CHAT_MAX_IN_FLIGHT = 8
AI_CHAT_MAX_WAITING = 16


def gate_limit(pool_total: int, thread_tokens: int) -> int:
    """Requests allowed in flight: never more than the connections left after
    headroom, never more than threadpool tokens (either excess re-opens the
    deadlock)."""
    return max(1, min(pool_total - POOL_HEADROOM, thread_tokens))


# nginx's code for a client that left before the answer; not a server error.
CLIENT_CLOSED_REQUEST = 499


class _Lane:
    """Places of its own for slow calls. A call waits here for one before it
    asks for a gate slot, so until then it costs a coroutine and never stands
    in front of a visitor (MEH-4560)."""

    def __init__(self, places: int, wait_seconds: float, max_waiting: int) -> None:
        self.semaphore = asyncio.Semaphore(places)
        self.wait_seconds = wait_seconds
        self.max_waiting = max_waiting
        self.waiting = 0  # one event loop: no lock

    async def enter(self) -> bool:
        """True: holds a place, the caller releases it. False: shed."""
        if self.semaphore.locked() and self.waiting >= self.max_waiting:
            return False
        self.waiting += 1
        try:
            await asyncio.wait_for(self.semaphore.acquire(), self.wait_seconds)
        except TimeoutError:
            return False
        finally:
            self.waiting -= 1
        return True


class DbBulkheadMiddleware:
    """Pure ASGI (no BaseHTTPMiddleware): waiting costs a coroutine, not a
    thread.

    The semaphore is not thread-safe and binds to the first loop it waits
    on. Fine in production (one loop). In tests, the shared app instance is
    driven by TestClient from more than one loop; that only matters once a
    test pushes more than ``limit`` concurrent requests through it."""

    def __init__(
        self,
        app: ASGIApp,
        limit: int | None = None,
        wait_seconds: float = WAIT_SECONDS,
        body_idle_seconds: float = BODY_IDLE_SECONDS,
        body_total_seconds: float = BODY_TOTAL_SECONDS,
    ) -> None:
        self.app = app
        if limit is None:
            from app.database import DB_MAX_OVERFLOW, DB_POOL_SIZE

            # The default limiter's size is readable without a running loop
            # only through anyio's own default (40); a deploy that raises it
            # would still be safe, just gated lower than it could be.
            limit = gate_limit(DB_POOL_SIZE + DB_MAX_OVERFLOW, _default_thread_tokens())
        self.limit = limit
        self.wait_seconds = wait_seconds
        self.body_idle_seconds = body_idle_seconds
        self.body_total_seconds = body_total_seconds
        # Bytes currently buffered across requests (one event loop: no lock).
        self.buffered = 0
        self.semaphore = asyncio.Semaphore(limit)
        # Read at construction, not bound as defaults, so a test can patch them.
        # Never the whole gate, even with a small pool.
        self.mcp = _Lane(
            max(1, min(MCP_MAX_IN_FLIGHT, limit - 1)), MCP_WAIT_SECONDS, MCP_MAX_WAITING
        )
        self.ai_chat = _Lane(
            max(1, min(AI_CHAT_MAX_IN_FLIGHT, limit - 1)),
            wait_seconds,
            AI_CHAT_MAX_WAITING,
        )
        self.mcp_deadline_seconds = MCP_DEADLINE_SECONDS

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["path"] in _BYPASS_PATHS:
            await self.app(scope, receive, send)
            return
        # MEH-3297: read the body BEFORE taking a slot. Starlette reads it
        # inside the app, and uvicorn has no body-read timeout, so a client
        # that sends headers and then trickles (or never sends) the body held
        # a slot for as long as it liked — 13 such connections and every other
        # request waited WAIT_SECONDS for a 503. Buffered here, a slow body
        # costs a coroutine, never a slot.
        reserved = 0
        try:
            if _has_body(scope):
                declared = _content_length(scope)
                if declared is not None and declared > MAX_BUFFERED_BODY:
                    await _send_error(send, 413, BODY_TOO_LARGE_DETAIL)
                    return
                try:
                    messages, reserved = await asyncio.wait_for(
                        self._read_body(receive), self.body_total_seconds
                    )
                except TimeoutError:
                    await _send_error(send, 408, BODY_TIMEOUT_DETAIL)
                    return
                except _BodyTooLarge:
                    await _send_error(send, 413, BODY_TOO_LARGE_DETAIL)
                    return
                except _OverBudget:
                    await _send_busy(send, close=True)
                    return
                if messages is None:  # client disconnected mid-body
                    # Nobody reads this, but a BaseHTTPMiddleware outside the
                    # gate turns silence into «No response returned.», a 500.
                    await _send_error(send, CLIENT_CLOSED_REQUEST, "")
                    return
                receive = _replay(messages, receive)
            await self._admit(scope, receive, send)
        finally:
            self.buffered -= reserved

    async def _read_body(self, receive: Receive) -> tuple[list[Message] | None, int]:
        """All `http.request` messages up to the last one (None on
        disconnect), and the bytes reserved against BUFFER_BUDGET.

        Bytes are reserved as they ARRIVE, never from the declared
        Content-Length: a client that declares 10 MB and sends nothing must
        cost no budget, or a handful of them would 503 every POST. Only bytes
        past FREE_BODY_BYTES are charged, so small bodies never see a 503 from
        the budget. The caller
        releases what is returned; on an exception path it is released here."""
        reserved = 0

        def reserve(n: int) -> None:
            nonlocal reserved
            if self.buffered + n > BUFFER_BUDGET:
                raise _OverBudget
            self.buffered += n
            reserved += n

        messages: list[Message] = []
        size = 0
        try:
            while True:
                message = await asyncio.wait_for(receive(), self.body_idle_seconds)
                if message["type"] == "http.disconnect":
                    return None, reserved
                chunk = len(message.get("body", b""))
                size += chunk
                if size > MAX_BUFFERED_BODY:
                    raise _BodyTooLarge
                billable = size - FREE_BODY_BYTES
                if billable > reserved:
                    reserve(billable - reserved)
                messages.append(message)
                if not message.get("more_body", False):
                    return messages, reserved
        except BaseException:
            self.buffered -= reserved
            raise

    async def _admit(self, scope: Scope, receive: Receive, send: Send) -> None:
        app = self.app
        if _is_under(scope["path"], MCP_PATH):
            lane, app = self.mcp, self._with_deadline
        elif scope["path"] == AI_CHAT_PATH:
            lane = self.ai_chat
        else:
            await self._admit_gated(scope, receive, send, app)
            return
        if not await lane.enter():
            await _send_busy(send)
            return
        try:
            await self._admit_gated(scope, receive, send, app)
        finally:
            lane.semaphore.release()

    async def _admit_gated(
        self, scope: Scope, receive: Receive, send: Send, app: ASGIApp
    ) -> None:
        try:
            await asyncio.wait_for(self.semaphore.acquire(), self.wait_seconds)
        except TimeoutError:
            await _send_busy(send)
            return
        try:
            await app(scope, receive, send)
        finally:
            self.semaphore.release()

    async def _with_deadline(self, scope: Scope, receive: Receive, send: Send) -> None:
        started = False

        async def tracking_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        # asyncio.timeout, not wait_for: only OUR deadline is handled here; a
        # TimeoutError raised by the app itself still reaches the error
        # middleware and Sentry.
        try:
            async with asyncio.timeout(self.mcp_deadline_seconds) as deadline:
                await self.app(scope, receive, tracking_send)
        except TimeoutError:
            if not deadline.expired():
                raise
            # ERROR so Sentry gets an event, not a breadcrumb (rate-limited by
            # the before_send budget, MEH-2114).
            log.error(
                "mcp_deadline_exceeded after %ss path=%s",
                self.mcp_deadline_seconds,
                scope["path"],
            )
            if not started:  # a half-sent response can only be cut off
                if scope["path"] in _READ_ONLY_MCP:
                    await _send_busy(send)
                else:
                    await _send_error(send, 503, CUT_OFF_DETAIL)


class _BodyTooLarge(Exception):
    pass


class _OverBudget(Exception):
    pass


def _content_length(scope: Scope) -> int | None:
    for name, value in scope.get("headers", []):
        if name == b"content-length":
            try:
                return int(value)
            except ValueError:
                return None
    return None


def _is_under(path: str, base: str) -> bool:
    return path == base or path.startswith(base + "/")


def _has_body(scope: Scope) -> bool:
    for name, value in scope.get("headers", []):
        if name == b"transfer-encoding":
            return True
        if name == b"content-length" and value.strip() not in (b"", b"0"):
            return True
    return False


def _replay(messages: list[Message], receive: Receive) -> Receive:
    """Hand the buffered body to the app, then fall through to the real
    `receive` (so disconnect detection during a streamed response still
    works)."""
    pending = list(messages)

    async def replay_receive() -> Message:
        if pending:
            return pending.pop(0)
        return await receive()

    return replay_receive


def _default_thread_tokens() -> int:
    try:
        return int(anyio.to_thread.current_default_thread_limiter().total_tokens)
    except RuntimeError:  # no running event loop at import time
        return 40


async def _send_busy(send: Send, close: bool = False) -> None:
    await _send_error(
        send,
        503,
        BUSY_DETAIL,
        [(b"retry-after", str(RETRY_AFTER_SECONDS).encode())],
        close=close,
    )


async def _send_error(
    send: Send,
    status: int,
    detail: str,
    extra_headers: list[tuple[bytes, bytes]] | None = None,
    close: bool = True,
) -> None:
    body = json.dumps({"detail": detail}, ensure_ascii=False).encode()
    headers = [
        (b"content-type", b"application/json; charset=utf-8"),
        (b"content-length", str(len(body)).encode()),
        *(extra_headers or []),
        (b"cache-control", b"no-store"),
    ]
    if close:
        # The connection may still be mid-body; don't leave it half-read. Off
        # only for the full-gate 503, whose body (if any) was fully read.
        headers.append((b"connection", b"close"))
    await send({"type": "http.response.start", "status": status, "headers": headers})
    await send({"type": "http.response.body", "body": body})
