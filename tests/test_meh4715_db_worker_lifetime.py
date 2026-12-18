"""The request may not close its Session while its worker still uses it."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from threading import Event

import pytest

from app.utils.db_worker import run_db_worker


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
                await run_db_worker(db_work)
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
        assert await run_db_worker(marker.get) == "request"

        def fail():
            raise ValueError("synthetic worker failure")

        with pytest.raises(ValueError, match="synthetic worker failure"):
            await run_db_worker(fail)

    asyncio.run(scenario())


def test_cancel_before_worker_starts_does_not_run_db_work():
    async def scenario():
        loop = asyncio.get_running_loop()
        loop.set_default_executor(ThreadPoolExecutor(max_workers=1))
        release = Event()
        entered = asyncio.Event()
        calls = []

        def occupy_worker():
            loop.call_soon_threadsafe(entered.set)
            assert release.wait(2), "test did not release the executor slot"

        async def request():
            try:
                await run_db_worker(calls.append, "db")
            finally:
                calls.append("close")

        blocker = loop.run_in_executor(None, occupy_worker)
        await asyncio.wait_for(entered.wait(), timeout=1)
        task = asyncio.create_task(request())
        await asyncio.sleep(0)  # request submits work behind the occupied slot
        task.cancel()
        try:
            with pytest.raises(asyncio.CancelledError):
                await asyncio.wait_for(asyncio.shield(task), timeout=1)
            assert calls == ["close"]
        finally:
            release.set()
            await blocker
            with pytest.raises(asyncio.CancelledError):
                await task
        await asyncio.to_thread(lambda: None)  # drain the executor's queued item
        assert calls == ["close"]

    asyncio.run(scenario())
