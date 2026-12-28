"""Offload synchronous operations that borrow a request's database session."""

import asyncio
from collections.abc import Callable
from contextvars import copy_context
from functools import partial
from threading import Lock
from typing import TYPE_CHECKING, ParamSpec, TypeVar

import anyio.to_thread
from anyio import CancelScope, CapacityLimiter

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

_P = ParamSpec("_P")
_T = TypeVar("_T")


async def run_db_worker(
    fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Keep a request Session alive on the asyncio executor lane."""
    return await _run_db_worker(partial(fn, *args, **kwargs), use_anyio=False)


async def run_db_worker_anyio(
    fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Keep a request Session alive on the original Starlette/AnyIO lane."""
    return await _run_db_worker(partial(fn, *args, **kwargs), use_anyio=True)


async def run_db_worker_for_session(
    session: "Session", fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Route a sequential request-session step without taking a new checkout
    on the lane that lets current connection holders finish.

    FastAPI dependencies can already have opened the transaction before the
    route starts. Session.in_transaction() is a local check; do not call this
    while another worker is using the same Session. A callback that commits
    then performs further queries must split those steps to route both.
    """
    offload = run_db_worker if session.in_transaction() else run_db_worker_anyio
    return await offload(fn, *args, **kwargs)


async def run_db_read_snapshot(
    session: "Session", fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Run a scoped AUTHENTICATED read with no transaction boundary in fn.

    The single-bind request Session already queried by auth may still own
    its connection. Then keep its short read out of both shared lanes so
    checkout waiters cannot hold the token it needs to finish. When auth
    committed and left no transaction, keep first checkout on ordinary
    AnyIO. Do not use with pending writes, a second bind, or a callback that
    commits/reopens a transaction.
    """
    limiter = CapacityLimiter(1) if session.in_transaction() else None
    return await _run_db_worker(
        partial(fn, *args, **kwargs), use_anyio=True, limiter=limiter
    )


async def _run_db_worker(
    call: Callable[[], _T], *, use_anyio: bool, limiter: CapacityLimiter | None = None
) -> _T:
    """Abandon queued work; drain started work before releasing the Session."""
    loop = asyncio.get_running_loop()
    finished: asyncio.Future[None] = loop.create_future()
    guard = Lock()
    started = abandoned = False

    def run() -> _T:
        nonlocal started
        with guard:
            if abandoned:
                raise asyncio.CancelledError
            started = True
        try:
            return call()
        finally:
            # A Task that awaits AnyIO can itself be cancelled before the
            # thread finishes. Observe completion in the callable itself.
            loop.call_soon_threadsafe(finished.set_result, None)

    if use_anyio:
        # None preserves the original AnyIO default limiter. Shield the child
        # so cancelling this request does not cancel it while using the Session.
        worker: asyncio.Future[_T] = asyncio.create_task(
            anyio.to_thread.run_sync(run, limiter=limiter)
        )
    else:
        worker = loop.run_in_executor(None, copy_context().run, run)

    try:
        return await asyncio.shield(worker)
    except asyncio.CancelledError:
        with guard:
            if not started:
                abandoned = True
                worker.cancel()
                raise
        # AnyIO level cancellation otherwise repeatedly cancels cleanup.
        # A direct Task.cancel() can still interrupt it; keep draining.
        with CancelScope(shield=True):
            while not finished.done():
                try:
                    await asyncio.wait({finished})
                except asyncio.CancelledError:
                    continue

        def consume_late_error(result: asyncio.Future[_T]) -> None:
            if not result.cancelled():
                result.exception()

        worker.add_done_callback(consume_late_error)
        raise
