"""Offload synchronous operations that borrow a request's database session."""

import asyncio
from collections.abc import Callable
from contextvars import copy_context
from functools import partial
from threading import Lock
from typing import ParamSpec, TypeVar

from anyio import CancelScope

_P = ParamSpec("_P")
_T = TypeVar("_T")


async def run_db_worker(
    fn: Callable[_P, _T], /, *args: _P.args, **kwargs: _P.kwargs
) -> _T:
    """Keep the request Session alive until its current worker is done.

    Shield the executor Future itself; cancelling an awaiting request
    cannot stop an already running Python thread. Propagate the original
    cancellation only after an active worker has stopped using the session.
    Work still queued when the request is cancelled must not start.
    """
    call = partial(fn, *args, **kwargs)
    guard = Lock()
    started = abandoned = False

    def run() -> _T:
        nonlocal started
        with guard:
            if abandoned:
                raise asyncio.CancelledError
            started = True
        return call()

    worker = asyncio.get_running_loop().run_in_executor(None, copy_context().run, run)
    try:
        return await asyncio.shield(worker)
    except asyncio.CancelledError:
        with guard:
            if not started:
                abandoned = True
                worker.cancel()
                raise
        # With AnyIO level cancellation, the cleanup await otherwise gets
        # immediately cancelled each time. Direct Task.cancel() can still
        # interrupt it, so keep waiting through repeated cancellation.
        with CancelScope(shield=True):
            while not worker.done():
                try:
                    await asyncio.wait({worker})
                except asyncio.CancelledError:
                    continue
            if not worker.cancelled():
                worker.exception()  # consume a late worker error, preserve cancellation
        raise
