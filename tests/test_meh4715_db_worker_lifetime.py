"""The request may not close its Session while its worker still uses it."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from threading import BoundedSemaphore, Event, Lock

import anyio.to_thread
import pytest

from app.utils.db_worker import run_db_worker, run_db_worker_anyio


@pytest.mark.parametrize("offload", [run_db_worker, run_db_worker_anyio])
@pytest.mark.parametrize("worker_error", [False, True])
def test_cancel_waits_for_worker_before_request_teardown(offload, worker_error):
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
                await offload(db_work)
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


@pytest.mark.parametrize("offload", [run_db_worker, run_db_worker_anyio])
def test_worker_preserves_context_result_and_error(offload):
    marker = ContextVar("marker", default="wrong")

    async def scenario():
        marker.set("request")
        assert await offload(marker.get) == "request"

        def fail():
            raise ValueError("synthetic worker failure")

        with pytest.raises(ValueError, match="synthetic worker failure"):
            await offload(fail)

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


def test_anyio_queued_cancellation_abandons_work_and_preserves_limiter():
    async def scenario():
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = 1
        calls = []

        async def request():
            try:
                await run_db_worker_anyio(calls.append, "db")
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
        await anyio.to_thread.run_sync(lambda: None)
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
                    await run_db_worker_anyio(db_work)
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


def test_anyio_checkout_waiters_leave_default_lane_for_a_db_holder():
    async def scenario():
        loop = asyncio.get_running_loop()
        default_workers = 5
        loop.set_default_executor(ThreadPoolExecutor(max_workers=default_workers))
        held = BoundedSemaphore(15)
        for _ in range(15):
            assert held.acquire(blocking=False)
        entered = asyncio.Event()
        lock = Lock()
        waiting = 0

        def checkout():
            nonlocal waiting
            with lock:
                waiting += 1
                if waiting == default_workers:
                    loop.call_soon_threadsafe(entered.set)
            assert held.acquire(timeout=2), "checkout starved by lane sharing"
            held.release()

        waiters = [
            asyncio.create_task(run_db_worker_anyio(checkout))
            for _ in range(default_workers)
        ]
        returned = False
        try:
            await asyncio.wait_for(entered.wait(), timeout=1)
            # A continuation of a request already holding a DB slot needs
            # the default lane. If the waiters moved there, it cannot run.
            await asyncio.wait_for(run_db_worker(held.release), timeout=0.5)
            returned = True
        finally:
            if not returned:
                held.release()
            await asyncio.gather(*waiters)
            for _ in range(14):
                held.release()

    anyio.run(scenario)
