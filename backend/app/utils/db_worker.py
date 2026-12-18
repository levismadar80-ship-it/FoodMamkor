"""Offload synchronous operations that borrow a request's database session."""

import asyncio
from collections.abc import Callable
from threading import Lock
from typing import ParamSpec, TypeVar

import anyio.to_thread
from anyio import CancelScope, CapacityLimiter

_P = ParamSpec("_P")
_T = TypeVar("_T")


async def run_db_holder_worker(
    fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Offload a continuation already holding its request's DB connection.

    Use only after checkout, never to acquire another connection. A private
    limiter (as in database._release_session) lets existing holders finish
    even when the default AnyIO lane is full of checkout waiters.
    """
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
            return fn(*args, **kwargs)
        finally:
            # A Task that awaits AnyIO can itself be cancelled before the
            # thread finishes. Observe completion in the callable itself.
            loop.call_soon_threadsafe(finished.set_result, None)

    # Shield the child so cancellation cannot close the Session mid-query.
    worker = asyncio.create_task(
        anyio.to_thread.run_sync(run, limiter=CapacityLimiter(1))
    )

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
