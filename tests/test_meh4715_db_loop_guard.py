"""MEH-4715: the guard in tests/_db_loop_guard.py, run against a real route.

A throwaway app with two routes that run the same query: an `async def` one
(the query runs on the event loop's thread) and a plain `def` one (FastAPI
runs it in its thread pool). The guard is installed on the app's real engine
by conftest, so the first must fail and the second must pass. The allow list
is checked too: every entry still names a function that exists, and a chunk-B
entry is an `async def` route (once it is fixed, it leaves the list).
"""

import importlib
import inspect

import pytest
from fastapi import Depends, FastAPI
from fastapi.concurrency import run_in_threadpool
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

import _db_loop_guard
from app.database import get_db

_probe = FastAPI()


@_probe.get("/on-loop")
async def _on_loop(db: Session = Depends(get_db)) -> dict[str, int]:
    return {"one": db.execute(text("select 1")).scalar_one()}


@_probe.get("/swallowed")
async def _swallowed(db: Session = Depends(get_db)) -> dict[str, str]:
    # The shape of an upload route that turns any failure into a 500.
    try:
        db.execute(text("select 1"))
    except Exception:
        return {"status": "error"}
    return {"status": "ok"}


@_probe.get("/in-thread")
def _in_thread(db: Session = Depends(get_db)) -> dict[str, int]:
    return {"one": db.execute(text("select 1")).scalar_one()}


@_probe.get("/offloaded")
async def _offloaded(db: Session = Depends(get_db)) -> dict[str, int]:
    one = await run_in_threadpool(lambda: db.execute(text("select 1")).scalar_one())
    return {"one": one}


def test_a_query_on_the_event_loop_fails():
    with pytest.raises(_db_loop_guard.DbOnEventLoop, match="event loop"):
        TestClient(_probe).get("/on-loop")
    assert len(_db_loop_guard.take_violations()) == 1, "a raise is also recorded"


def test_a_query_on_the_event_loop_is_recorded_even_when_caught():
    # The route swallows the error, so only the record can catch it; the
    # autouse fixture in conftest fails such a test at teardown.
    assert TestClient(_probe).get("/swallowed").json() == {"status": "error"}
    seen = _db_loop_guard.take_violations()
    assert len(seen) == 1, seen


def test_a_def_route_and_an_offloaded_query_pass():
    client = TestClient(_probe)
    assert client.get("/in-thread").json() == {"one": 1}
    assert client.get("/offloaded").json() == {"one": 1}


@pytest.mark.parametrize("key", sorted(_db_loop_guard.ALLOWED_ON_LOOP))
def test_every_allowed_function_still_exists(key):
    module, name = key
    fn = getattr(importlib.import_module(module), name, None)
    assert fn is not None, f"{module}.{name} is gone, a stale line: take it off ALLOWED_ON_LOOP"
    fn = inspect.unwrap(fn)  # lifespan is an @asynccontextmanager
    assert inspect.iscoroutinefunction(fn) or inspect.isasyncgenfunction(fn), (
        f"{module}.{name} is no longer async: take it off ALLOWED_ON_LOOP"
    )
