"""The request may not close its Session while its worker still uses it."""

import asyncio
from contextvars import ContextVar
from threading import Event

import anyio.to_thread
import pytest

from app.utils import db_worker
from app.utils.db_worker import run_db_holder_worker


@pytest.mark.parametrize("worker_error", [False, True])
def test_cancel_waits_for_worker_before_request_teardown(worker_error):
    async def scenario():
        started = asyncio.Event()
        release = Event()
        finished = Event()
        closed = Event()
        loop = asyncio.get_running_loop()

        def db_work():
            loop.call_soon_threadsafe(started.set)
            try:
                assert release.wait(2), "test did not release the worker"
                assert not closed.is_set(), "request closed a borrowed Session"
                if worker_error:
                    raise ValueError("synthetic failure after cancellation")
            finally:
                finished.set()

        async def request():
            try:
                await run_db_holder_worker(db_work)
            finally:
                closed.set()

        task = asyncio.create_task(request())
        try:
            await asyncio.wait_for(started.wait(), timeout=1)
            for _ in range(2):
                task.cancel()
                await asyncio.sleep(0)
                assert not closed.is_set()
        finally:
            release.set()
            with pytest.raises(asyncio.CancelledError):
                await task
        assert finished.is_set()
        assert closed.is_set()

    asyncio.run(scenario())


def test_worker_preserves_context_result_and_error():
    marker = ContextVar("marker", default="wrong")

    async def scenario():
        marker.set("request")
        assert await run_db_holder_worker(marker.get) == "request"

        def fail():
            raise ValueError("synthetic worker failure")

        with pytest.raises(ValueError, match="synthetic worker failure"):
            await run_db_holder_worker(fail)

    asyncio.run(scenario())


def test_queued_cancellation_abandons_holder_work(monkeypatch):
    async def scenario():
        # Inject an occupied private limiter to exercise the queued path.
        limiter = anyio.CapacityLimiter(1)
        monkeypatch.setattr(db_worker, "CapacityLimiter", lambda _: limiter)
        calls = []

        async def request():
            try:
                await run_db_holder_worker(calls.append, "db")
            finally:
                calls.append("close")

        async with limiter:
            task = asyncio.create_task(request())
            with anyio.fail_after(1):
                while not limiter.statistics().tasks_waiting:
                    await anyio.sleep(0)
            task.cancel()
            with pytest.raises(asyncio.CancelledError):
                await task
            assert calls == ["close"]
        # Drain the same AnyIO lane; the queued callable must not resurrect.
        await anyio.to_thread.run_sync(lambda: None, limiter=limiter)
        assert calls == ["close"]

    anyio.run(scenario)


def test_anyio_nested_scopes_do_not_close_during_running_worker():
    async def scenario():
        loop = asyncio.get_running_loop()
        started = asyncio.Event()
        release = Event()
        closed = Event()

        def db_work():
            loop.call_soon_threadsafe(started.set)
            assert release.wait(2), "test did not release the worker"
            assert not closed.is_set(), "request closed a borrowed Session"

        async def request(outer, inner):
            try:
                with outer, inner:
                    await run_db_holder_worker(db_work)
            finally:
                closed.set()

        outer, inner = anyio.CancelScope(), anyio.CancelScope()
        task = asyncio.create_task(request(outer, inner))
        try:
            await asyncio.wait_for(started.wait(), timeout=1)
            inner.cancel()
            outer.cancel()
            for _ in range(2):
                task.cancel()
                await asyncio.sleep(0)
                assert not closed.is_set()
        finally:
            release.set()
            try:
                await asyncio.wait_for(task, timeout=1)
            except asyncio.CancelledError:
                pass
        assert closed.is_set()

    anyio.run(scenario)
