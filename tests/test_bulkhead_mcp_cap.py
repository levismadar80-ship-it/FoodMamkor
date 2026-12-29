"""Incident 07/12/2026: MCP calls that never finish must not take the site down.

On production every POST /api/mcp hung until the client gave up, each one
holding a gate slot; a dozen AI clients at once filled the gate and every page
answered 503 «האתר עמוס כרגע». These tests drive the real DbBulkheadMiddleware
with a stand-in app whose /mcp never answers (the production symptom) and
check what the rest of the site gets.

Shown failing against the gate before the fix (MCP had no cap of its own and
no deadline): ``test_hung_mcp_calls_leave_room_for_visitors`` got 503 for the
visitor, and ``test_a_hung_mcp_call_is_cut_off_and_frees_its_slot`` timed out.
"""

import asyncio

import httpx
import pytest

from app import db_bulkhead
from app.db_bulkhead import DbBulkheadMiddleware
from app.api_errors import detail_text

LIMIT = 4


def _app(hang: asyncio.Event):
    async def app(scope, receive, send):
        if scope["path"].startswith("/mcp"):
            await hang.wait()  # the production symptom: never answers
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    return app


def _client(gate):
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=gate), base_url="http://t"
    )


def test_hung_mcp_calls_leave_room_for_visitors(monkeypatch):
    monkeypatch.setattr(db_bulkhead, "MCP_WAIT_SECONDS", 0.3)

    async def run():
        hang = asyncio.Event()
        gate = DbBulkheadMiddleware(_app(hang), limit=LIMIT, wait_seconds=0.5)
        async with _client(gate) as c:
            mcp = [asyncio.create_task(c.get("/mcp")) for _ in range(LIMIT + 2)]
            await asyncio.sleep(0.1)
            visitor = await c.get("/producers")
            # MEH-4560: over the cap a call waits for an MCP place, then is shed.
            done, _ = await asyncio.wait(
                mcp, timeout=3, return_when=asyncio.ALL_COMPLETED
            )
            shed = list(done)
            hang.set()
            await asyncio.gather(*mcp)
        return visitor, shed

    visitor, shed = asyncio.run(run())
    assert visitor.status_code == 200
    # Over the MCP cap the extra calls are shed once their wait runs out.
    assert len(shed) == LIMIT + 2 - db_bulkhead.MCP_MAX_IN_FLIGHT
    assert all(t.result().status_code == 503 for t in shed)


@pytest.mark.parametrize(
    ("path", "detail", "retry"),
    [
        # Nothing tells the app to send a write again: it may have been saved.
        ("/mcp/admin", "CUT_OFF_DETAIL", False),
        ("/mcp/owner", "CUT_OFF_DETAIL", False),
        # The public directory only reads.
        ("/mcp", "BUSY_DETAIL", True),
    ],
)
def test_a_hung_mcp_call_is_cut_off_and_frees_its_slot(
    monkeypatch, path, detail, retry
):
    monkeypatch.setattr(db_bulkhead, "MCP_DEADLINE_SECONDS", 0.2)

    async def run():
        hang = asyncio.Event()
        gate = DbBulkheadMiddleware(_app(hang), limit=LIMIT, wait_seconds=0.5)
        async with _client(gate) as c:
            r = await asyncio.wait_for(c.post(path, content=b"{}"), 5)
        return r, gate

    r, gate = asyncio.run(run())
    assert r.status_code == 503
    assert detail_text(r.json()["detail"]) == getattr(db_bulkhead, detail)
    assert ("retry-after" in r.headers) is retry
    assert gate.semaphore._value == LIMIT
    assert gate.mcp.semaphore._value == db_bulkhead.MCP_MAX_IN_FLIGHT


def test_a_normal_mcp_call_is_untouched():
    async def run():
        hang = asyncio.Event()
        hang.set()
        gate = DbBulkheadMiddleware(_app(hang), limit=LIMIT)
        async with _client(gate) as c:
            return await c.post("/mcp/owner", content=b"{}")

    r = asyncio.run(run())
    assert r.status_code == 200
    assert r.text == "ok"


def test_a_call_cut_off_after_its_answer_started_is_not_answered_twice(monkeypatch):
    monkeypatch.setattr(db_bulkhead, "MCP_DEADLINE_SECONDS", 0.2)
    starts = []

    async def app(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await asyncio.Event().wait()  # started, then hangs mid-body

    async def send(message):
        if message["type"] == "http.response.start":
            starts.append(message["status"])

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def run():
        gate = DbBulkheadMiddleware(app, limit=LIMIT)
        scope = {
            "type": "http",
            "path": "/mcp/customer",
            "method": "GET",
            "headers": [],
        }
        await asyncio.wait_for(gate(scope, receive, send), 5)
        return gate

    gate = asyncio.run(run())
    assert starts == [200]
    assert gate.semaphore._value == LIMIT
    assert gate.mcp.semaphore._value == db_bulkhead.MCP_MAX_IN_FLIGHT


def test_a_small_gate_always_keeps_a_place_for_visitors():
    gate = DbBulkheadMiddleware(_app(asyncio.Event()), limit=2)
    assert gate.mcp.semaphore._value == 1


def test_a_burst_of_quick_mcp_calls_all_get_through():
    """MEH-4560: an AI assistant sends its tool calls in parallel. Measured on
    production 10/12: 9 at once, 6 answered 503 in ~26 ms. Over the cap a quick
    call waits for a place instead. Red on the old gate (3 of 6 got 503)."""

    async def app(scope, receive, send):
        await asyncio.sleep(0.05)  # one catalog read
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    async def run():
        gate = DbBulkheadMiddleware(app, limit=LIMIT)
        async with _client(gate) as c:
            return await asyncio.gather(
                *(c.post("/mcp", content=b"{}") for _ in range(6))
            )

    statuses = [r.status_code for r in asyncio.run(run())]
    assert statuses == [200] * 6, statuses


def test_a_flood_of_mcp_calls_is_shed_without_waiting(monkeypatch):
    """MEH-4560: only MCP_MAX_WAITING calls may wait; the rest get 503 at once."""
    monkeypatch.setattr(db_bulkhead, "MCP_WAIT_SECONDS", 2.0)
    monkeypatch.setattr(db_bulkhead, "MCP_MAX_WAITING", 2)

    async def run():
        hang = asyncio.Event()
        gate = DbBulkheadMiddleware(_app(hang), limit=LIMIT)
        async with _client(gate) as c:
            calls = [asyncio.create_task(c.get("/mcp")) for _ in range(3 + 2 + 4)]
            done, _ = await asyncio.wait(calls, timeout=1)
            waiting = gate.mcp.waiting
            hang.set()
            await asyncio.gather(*calls)
        return done, waiting

    done, waiting = asyncio.run(run())
    assert waiting == 2
    assert len(done) == 4
    assert all(t.result().status_code == 503 for t in done)


def test_slow_chat_answers_leave_room_for_visitors():
    """MEH-4900: a chat answer holds its slot for many seconds."""

    async def run():
        hang = asyncio.Event()

        async def app(scope, receive, send):
            if scope["path"] == "/chat":
                await hang.wait()
            await send({"type": "http.response.start", "status": 200, "headers": []})
            await send({"type": "http.response.body", "body": b"ok"})

        gate = DbBulkheadMiddleware(app, limit=LIMIT, wait_seconds=0.5)
        async with _client(gate) as c:
            paths = ("/chat",) * LIMIT * 2
            chats = [asyncio.create_task(c.post(p, content=b"{}")) for p in paths]
            await asyncio.sleep(0.1)
            others = [await c.get(p) for p in ("/producers", "/chat/owner/confirm")]
            hang.set()
            await asyncio.gather(*chats)
        return others

    assert [r.status_code for r in asyncio.run(run())] == [200, 200]
