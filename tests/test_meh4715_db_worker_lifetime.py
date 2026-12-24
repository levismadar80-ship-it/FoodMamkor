"""The request may not close its Session while its worker still uses it."""

import asyncio
from concurrent.futures import ThreadPoolExecutor
from contextvars import ContextVar
from threading import BoundedSemaphore, Event, Lock

import anyio.to_thread
import pytest

from _pool_engines import engine_kinds, pool_engine
from app.utils.db_worker import (
    run_db_worker,
    run_db_worker_anyio,
    run_db_worker_for_session,
)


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


@engine_kinds
def test_owner_invite_checkout_does_not_starve_a_connection_holder(
    monkeypatch, engine_kind
):
    """New first checkouts must not queue the accepted request behind them."""
    from inspect import unwrap
    from types import SimpleNamespace

    from sqlalchemy import text
    from sqlalchemy.exc import TimeoutError as PoolTimeout
    from sqlalchemy.orm import Session
    from sqlalchemy.pool import QueuePool

    from app.routers import producer_owner_invite as invite

    expected = object()

    async def scenario():
        finished_checks = asyncio.Event()
        loop = asyncio.get_running_loop()
        n = 3
        loop.set_default_executor(ThreadPoolExecutor(max_workers=n))
        engine = pool_engine(
            engine_kind,
            poolclass=QueuePool,
            pool_size=1,
            max_overflow=0,
            pool_timeout=0.75,
        )
        waiting = asyncio.Event()
        permit_password = asyncio.Event()
        checks = _synthetic_invite_checkout_probe(loop, waiting, n, text)

        async def password_policy(_password):
            finished_checks.set()
            await permit_password.wait()
            return SimpleNamespace(ok=True)

        def claim(session, _body, _claim, _reply):
            assert session.in_transaction()
            session.commit()
            return expected

        monkeypatch.setattr(invite, "_checks_before_password", checks)
        monkeypatch.setattr(invite, "validate_password", password_policy)
        monkeypatch.setattr(invite, "hash_password", lambda _: "synthetic")
        monkeypatch.setattr(invite, "_claim_and_create", claim)
        endpoint = unwrap(invite.accept_owner_invite)

        async def call(holder):
            with Session(engine) as session:
                return await endpoint(
                    # The sign-out of the session it replaces reads the cookies.
                    SimpleNamespace(cookies={}),
                    None,
                    SimpleNamespace(holder=holder, password="example-placeholder"),
                    None,
                    session,
                )

        primary = asyncio.create_task(call(True))
        incoming = []
        try:
            await asyncio.wait_for(finished_checks.wait(), timeout=2)
            incoming = [asyncio.create_task(call(False)) for _ in range(n)]
            await asyncio.wait_for(waiting.wait(), timeout=2)
            permit_password.set()
            assert await asyncio.wait_for(primary, timeout=2) is expected
            outcomes = await asyncio.gather(*incoming, return_exceptions=True)
            assert not any(isinstance(result, PoolTimeout) for result in outcomes)
            assert all(isinstance(result, LookupError) for result in outcomes)
        finally:
            permit_password.set()
            await asyncio.gather(primary, *incoming, return_exceptions=True)
            engine.dispose()

    asyncio.run(scenario())


def _synthetic_invite_checkout_probe(loop, waiting, n, text):
    count_lock = Lock()
    waiters = 0

    def checks(session, body):
        nonlocal waiters
        if not body.holder:
            with count_lock:
                waiters += 1
                if waiters == n:
                    loop.call_soon_threadsafe(waiting.set)
        session.execute(text("select 1"))
        if not body.holder:
            session.rollback()
            raise LookupError("synthetic rejection")
        return object(), {}, "synthetic"

    return checks


@engine_kinds
def test_authenticated_session_holder_does_not_wait_for_anyio_checkout_lane(
    engine_kind,
):
    """The authentication dependency already used this same request Session."""
    from sqlalchemy import text
    from sqlalchemy.orm import Session

    async def scenario():
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = 1
        engine = pool_engine(engine_kind)
        try:
            with Session(engine) as session:
                # Put the first SQL on the default worker thread so the SQLite
                # connection belongs to a consistent lane under test.
                await run_db_worker(session.execute, text("select 1"))
                assert session.in_transaction()
                async with limiter:
                    await asyncio.wait_for(
                        run_db_worker_for_session(session, session.commit), timeout=0.5
                    )
                assert not session.in_transaction()
        finally:
            engine.dispose()

    anyio.run(scenario)


@pytest.mark.parametrize("occupy_checkout_lane", [False, True])
def test_admin_product_cleanup_rechecks_shared_image_and_drains_on_cancel(
    monkeypatch, occupy_checkout_lane
):
    """Fresh post-commit reference lookup is on AnyIO; still borrows the Session."""
    from inspect import unwrap
    from types import SimpleNamespace

    from app import cloudinary_utils
    from app.routers import upload

    async def scenario():
        loop = asyncio.get_running_loop()
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = 1
        cleanup_entered = asyncio.Event()
        cleanup_release = Event()
        cleanup_done = Event()
        session_closed = Event()
        events = []
        product = SimpleNamespace(id=1, producer_id=2, image_url="synthetic-old")

        class SessionDouble:
            in_tx = True

            def in_transaction(self):
                return self.in_tx

            def query(self, _model):
                return self

            def filter(self, _expression):
                return self

            def first(self):
                return product

            def commit(self):
                assert self.in_tx
                self.in_tx = False
                events.append("commit")

        session = SessionDouble()

        def check_shared_reference(url, *, context, db):
            assert url == "synthetic-old"
            assert context
            assert db is session
            assert not db.in_tx
            events.append("reference-check")
            loop.call_soon_threadsafe(cleanup_entered.set)
            try:
                assert cleanup_release.wait(2)
                assert not session_closed.is_set()
            finally:
                cleanup_done.set()
            return True

        monkeypatch.setattr(upload, "read_validated_image", _synthetic_image_bytes)
        monkeypatch.setattr(upload, "_upload_to_own_folder", _synthetic_store_image)
        monkeypatch.setattr(cloudinary_utils, "destroy_image", check_shared_reference)

        async def request():
            try:
                await unwrap(upload.admin_upload_product_image)(
                    None, 1, None, SimpleNamespace(id=3), session
                )
            finally:
                session_closed.set()

        if occupy_checkout_lane:
            task = await _start_upload_while_checkout_lane_full(
                request, limiter, cleanup_entered, cleanup_release, events
            )
        else:
            task = asyncio.create_task(request())
        await _cancel_upload_cleanup(
            task, cleanup_entered, cleanup_release, session_closed
        )
        assert cleanup_done.is_set()
        assert session_closed.is_set()
        assert events == ["commit", "reference-check"]

    anyio.run(scenario)


async def _start_upload_while_checkout_lane_full(
    request, limiter, cleanup_entered, cleanup_release, events
):
    async with limiter:
        task = asyncio.create_task(request())
        try:
            with anyio.fail_after(1):
                while (
                    not limiter.statistics().tasks_waiting
                    and not cleanup_entered.is_set()
                ):
                    await anyio.sleep(0)
            assert events == ["commit"]
        except BaseException:
            cleanup_release.set()
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
            raise
    return task


async def _cancel_upload_cleanup(task, entered, release, session_closed):
    try:
        await asyncio.wait_for(entered.wait(), timeout=1)
        task.cancel()
        await asyncio.sleep(0)
        assert not session_closed.is_set()
    finally:
        release.set()
        with pytest.raises(asyncio.CancelledError):
            await task


async def _synthetic_image_bytes(_file):
    return b"synthetic"


async def _synthetic_store_image(_data, _user):
    return "synthetic-new"
