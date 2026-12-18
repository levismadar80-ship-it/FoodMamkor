"""MEH-4715: text drafts separate request DB reads from provider work."""

import asyncio
import threading
from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import anyio.to_thread
import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import QueuePool

from app.routers import form_fill, page_fill
from app.schemas.page_fill import PageDraft

BUSINESS = "47f6b018-da12-44f5-a011-12b2daf7fb85"
BODY = {"text": "A synthetic draft with enough words to submit."}


@pytest.mark.parametrize(
    ("path", "form", "rows", "choices"),
    [
        (
            "/producers/me/ai-fill/recipe",
            "recipe",
            [(BUSINESS, "Bread")],
            {"product_ids": [(BUSINESS, "Bread")]},
        ),
        (
            f"/admin/producers/{BUSINESS}/ai-fill/experience",
            "experience",
            [("חיפה",)],
            {form_fill.form_filler.KNOWN_CITIES: [("חיפה", "חיפה")]},
        ),
        ("/producers/me/page-fill/read", None, [(7, "Bakery")], [(7, "Bakery")]),
        (
            f"/admin/producers/{BUSINESS}/page-fill/read",
            None,
            [(7, "Bakery")],
            [(7, "Bakery")],
        ),
    ],
)
@pytest.mark.parametrize("cancel", [False, True], ids=["worker-lanes", "cancel-drain"])
def test_text_draft_worker_lanes(monkeypatch, path, form, rows, choices, cancel):
    async def exercise():
        loop = asyncio.get_running_loop()
        loop.set_default_executor(
            ThreadPoolExecutor(thread_name_prefix="draft-provider")
        )
        entered = asyncio.Event()
        release = threading.Event()
        read_done = threading.Event()
        closed = []
        reads = []
        calls = []

        class ReadSession:
            def get(self, *_args):
                return object()

            def query(self, *_args):
                return self

            def filter(self, *_args):
                return self

            def order_by(self, *_args):
                return self

            def first(self):
                return (BUSINESS,)

            def all(self):
                reads.append(threading.current_thread().name)
                loop.call_soon_threadsafe(entered.set)
                if cancel and not release.wait(5):
                    raise AssertionError("test did not release DB read")
                read_done.set()
                return rows

        async def auth():
            return SimpleNamespace(producer_id=BUSINESS)

        async def database():
            try:
                yield ReadSession()
            finally:
                closed.append(read_done.is_set())

        def provider(*args):
            calls.append((threading.current_thread().name, args))
            return {"title": "Draft"} if form else PageDraft(description="Draft")

        app = FastAPI()
        app.include_router(form_fill.router)
        app.include_router(page_fill.router)
        app.dependency_overrides.update(
            {
                form_fill.get_db: database,
                form_fill._mark_owner: auth,
                form_fill.require_admin: auth,
            }
        )
        monkeypatch.setattr(form_fill.limiter, "enabled", False)
        monkeypatch.setattr(form_fill.form_filler, "fill", provider)
        monkeypatch.setattr(page_fill, "read_page", provider)

        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            if cancel:
                request = asyncio.create_task(client.post(path, json=BODY))
                try:
                    await asyncio.wait_for(entered.wait(), timeout=5)
                    request.cancel()
                    await asyncio.sleep(
                        0
                    )  # Deliver cancellation while the read is blocked.
                    request.cancel()
                    await asyncio.sleep(0)
                    assert not closed, (
                        "dependency closed while DB read was still running"
                    )
                finally:
                    release.set()
                    with pytest.raises(asyncio.CancelledError):
                        await asyncio.wait_for(request, timeout=5)
                    # Also drain the unguarded worker when checking the red revision.
                    await asyncio.wait_for(
                        asyncio.to_thread(read_done.wait, 5), timeout=6
                    )
                assert not calls
            else:
                response = await client.post(path, json=BODY)
                assert response.status_code == 200
                assert response.json()["draft"]
                assert len(calls) == 1
                thread, args = calls[0]
                assert thread.startswith("draft-provider"), f"provider used {thread}"
                expected = (BODY["text"], choices)
                assert args == ((form, *expected) if form else expected)

        assert closed == [True]
        assert len(reads) == 1
        assert reads[0] != threading.current_thread().name
        assert not reads[0].startswith("draft-provider")

    asyncio.run(exercise())


def test_page_draft_finishes_while_checkout_waits(monkeypatch):
    """Use a real one-connection QueuePool and FastAPI request-session caching."""

    async def exercise():
        engine = create_engine(
            "sqlite+pysqlite://",
            poolclass=QueuePool,
            pool_size=1,
            max_overflow=0,
            pool_timeout=5,
            connect_args={"check_same_thread": False},
        )
        limiter = anyio.to_thread.current_default_thread_limiter()
        limiter.total_tokens = 1
        loop = asyncio.get_running_loop()
        waiter_started = asyncio.Event()
        waiter: asyncio.Task[None] | None = None
        authed_session: Session | None = None

        async def database():
            with Session(engine) as db:
                yield db

        def query(db: Session) -> int:
            return db.execute(text("SELECT 7")).scalar_one()

        def wait_for_checkout() -> None:
            loop.call_soon_threadsafe(waiter_started.set)
            with engine.connect():
                pass

        async def auth(db: Session = Depends(page_fill.get_db)):
            nonlocal authed_session, waiter
            assert await anyio.to_thread.run_sync(query, db) == 7
            authed_session = db
            assert engine.pool.checkedout() == 1
            waiter = asyncio.create_task(anyio.to_thread.run_sync(wait_for_checkout))
            await asyncio.wait_for(waiter_started.wait(), timeout=2)
            assert limiter.borrowed_tokens == 1
            return SimpleNamespace(producer_id=BUSINESS)

        def categories(db: Session) -> list[tuple[int, str]]:
            assert db is authed_session
            assert waiter is not None and not waiter.done()
            return [(query(db), "Bakery")]

        app = FastAPI()
        app.include_router(page_fill.router)
        app.dependency_overrides.update(
            {page_fill.get_db: database, page_fill._mark_owner: auth}
        )
        monkeypatch.setattr(page_fill.limiter, "enabled", False)
        monkeypatch.setattr(page_fill, "_categories", categories)
        monkeypatch.setattr(
            page_fill,
            "read_page",
            lambda *_args: PageDraft(description="Draft"),
        )
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url="http://test"
            ) as client:
                response = await asyncio.wait_for(
                    client.post("/producers/me/page-fill/read", json=BODY), timeout=2
                )
            assert response.status_code == 200
            assert response.json()["draft"]
        finally:
            if waiter is not None:
                await asyncio.wait_for(waiter, timeout=5)
            engine.dispose()

    asyncio.run(exercise())
