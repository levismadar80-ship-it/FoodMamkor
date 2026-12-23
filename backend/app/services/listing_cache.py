# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC (MEH-3625)
"""
Module:   listing_cache
Purpose:  One computation for identical public business-list reads: requests
          for the same filters that arrive together wait for the first one, and
          its answer is reused for TTL_SECONDS or until a public row is saved.
Touches:  process memory only (at most MAX_PAGES serialized pages).
Does NOT: cache a text search (it is logged, and may fall back to a model), a
          cursor walk or a sync read (`updated_since`) · know what is public
          (page_revalidate.PUBLIC_TABLES does, and calls clear()) · share
          between processes (the app runs one worker, startup.py MEH-1319).
Related:  app/routers/producers.py (list_producers, the only reader);
          app/services/page_revalidate.py (request_refresh drops the pages).
History:  MEH-3625 (creation). Building a page is CPU work under the GIL, so
          a burst of N reads took N times as long: production p95 went from
          80 ms to 2 s in a month, with 34 businesses.
"""

from __future__ import annotations

import logging
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from concurrent.futures import Future
from dataclasses import dataclass
from datetime import datetime

from app.services.search_service import SearchFilters

logger = logging.getLogger(__name__)

# Short on purpose: it bounds what no save announces (time passing, raw SQL,
# and saves to tables outside PUBLIC_TABLES: orders, favourites, kashrut). It adds to the shared-cache window in producers.py.
TTL_SECONDS = 15.0
# A full page is about 200 KB; filters are free-form, so the count is capped.
MAX_PAGES = 64
# A reader never hangs on a stuck leader: past this it computes for itself.
WAIT_SECONDS = 5.0


@dataclass(frozen=True)
class Page:
    """A serialized page. `as_of`: when it was read (the cursor's moment)."""

    body: bytes
    count: int
    total: int
    as_of: datetime
    # MEH-4239: the number next to each filter option, when they were asked for.
    facets: dict[str, int] | None = None


_lock = threading.Lock()
# key → (expires at, page); newest last.
_pages: OrderedDict[str, tuple[float, Page]] = OrderedDict()
_in_flight: dict[str, Future[Page]] = {}
# Bumped by clear(). A page whose read began before a save is not kept.
_generation = 0
# Off until page_revalidate.install() runs: pages nobody drops are not kept.
_enabled = False


def set_enabled(value: bool) -> None:
    global _enabled
    _enabled = value
    clear()


def cacheable(filters: SearchFilters) -> bool:
    """False for a text search, a cursor walk and a sync read (see header)."""
    return not (
        (filters.search_q or "").strip()
        or filters.created_before
        or filters.updated_since
    )


def clear() -> None:
    """Forget every page. A read already running is not joined by later ones."""
    global _generation
    with _lock:
        _generation += 1
        _pages.clear()
        _in_flight.clear()


def shared_page(
    filters: SearchFilters, compute: Callable[[], Page], *, facets: bool = False
) -> Page:
    """The page for these filters: kept, being computed by someone, or ours.
    A page with the filter counts is another entry than the same page without."""
    if not _enabled:
        return compute()
    key = f"{facets}:{filters!r}"
    with _lock:
        hit = _pages.get(key)
        if hit and hit[0] > time.monotonic():
            _pages.move_to_end(key)
            return hit[1]
        running = _in_flight.get(key)
        if running is None:
            mine: Future[Page] = Future()
            _in_flight[key] = mine
            generation = _generation
    if running is not None:
        try:
            return running.result(timeout=WAIT_SECONDS)
        except Exception as exc:  # noqa: BLE001 — too slow, or it failed: try for ourselves
            logger.warning(
                "listing_cache: shared read gave no page (%s), reading alone",
                type(exc).__name__,
            )
            with _lock:  # a stuck read must not hold up those that come next
                if _in_flight.get(key) is running:
                    del _in_flight[key]
            return compute()
    return _compute_and_share(key, mine, generation, compute)


def _compute_and_share(
    key: str, mine: Future[Page], generation: int, compute: Callable[[], Page]
) -> Page:
    try:
        page = compute()
    except BaseException as exc:
        with _lock:
            if _in_flight.get(key) is mine:
                del _in_flight[key]
        mine.set_exception(exc)
        raise
    with _lock:
        if _in_flight.get(key) is mine:
            del _in_flight[key]
        if generation == _generation:
            _pages[key] = (time.monotonic() + TTL_SECONDS, page)
            _pages.move_to_end(key)
            while len(_pages) > MAX_PAGES:
                _pages.popitem(last=False)
    mine.set_result(page)
    return page
