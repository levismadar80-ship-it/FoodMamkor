# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC, the mypy line is added by Sapir (MEH-4637)
"""
Module:   page_revalidate
Purpose:  After a commit that changed what a business page shows, tell the
          site to drop its cached business pages, so the change is on the page
          seconds later while the pages stay cached for an hour otherwise.
Touches:  outbound HTTPS POST to {frontend_url}/revalidate.json (httpx), with
          the shared secret REVALIDATE_SECRET in a header. No DB writes.
Does NOT: refresh one page by slug (one tag, «producers», covers them all:
          the listing, the category pages and every business page read it) ·
          retry a failed call (the hourly expiry is the fallback) · decide
          what is public — the table list below does, coarsely, by design.
Related:  frontend/app/revalidate.json/route.js (the receiver);
          frontend/lib/producer-cache.js (the tag and the hourly expiry);
          app/services/indexnow.py (the per-route ping this does NOT copy:
          a global listener cannot miss a write path).
History:  MEH-4637 (creation, cut Vercel ISR writes: a 60 s timer became an
          hour plus a refresh on change).
"""

from __future__ import annotations

import logging
import os
import threading
from typing import Any

import httpx
from sqlalchemy import event
from sqlalchemy.orm import Session

from app.config import settings

logger = logging.getLogger(__name__)

# MEH-4637: the tables whose rows a public business page, the listing or a
# category page shows. A write to any other table (page views, clicks,
# outbox, orders, audit) never refreshes a page — those are the hot ones.
PUBLIC_TABLES = frozenset(
    {
        "producers",
        "products",
        "product_variants",
        "product_option_groups",
        "product_option_links",
        "product_tags",
        "delivery_areas",
        "producer_locations",
        "producer_offers",
        "producer_categories",
        "categories",
        "producer_reviews",
        "review_photos",
        "events",
        "experiences",
        "group_buys",
        "producer_posts",
        "producer_recipes",
        "producer_order_settings",
        "producer_order_windows",
        "rescue_offers",
        "retired_slugs",
    }
)
TAGS = ("producers",)
DEBOUNCE_SECONDS = 5.0
TIMEOUT_SECONDS = 5.0
_FLAG = "meh4637_public_change"


def _secret() -> str:
    # Read from the environment, not Settings: one optional secret, read on
    # every send so a value set on Railway takes effect without a code change.
    return os.getenv("REVALIDATE_SECRET", "").strip()


def touches_public(session: Session) -> bool:
    """True when the pending flush adds, changes or deletes a public row."""
    for obj in (*session.new, *session.deleted):
        if getattr(obj, "__tablename__", None) in PUBLIC_TABLES:
            return True
    for obj in session.dirty:
        if getattr(obj, "__tablename__", None) in PUBLIC_TABLES and session.is_modified(
            obj
        ):
            return True
    return False


def _after_flush(session: Session, _ctx: Any) -> None:
    if not session.info.get(_FLAG) and touches_public(session):
        session.info[_FLAG] = True


def _after_commit(session: Session) -> None:
    if session.info.pop(_FLAG, False):
        request_refresh()


def _after_rollback(session: Session) -> None:
    session.info.pop(_FLAG, None)


class _Sender:
    """One pending call at a time: a burst of saves is one refresh."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._timer: threading.Timer | None = None

    def request(self) -> None:
        with self._lock:
            if self._timer is not None:
                return  # a refresh is already on its way; it covers this one
            self._timer = threading.Timer(DEBOUNCE_SECONDS, self._fire)
            self._timer.daemon = True
            self._timer.start()

    def _fire(self) -> None:
        with self._lock:
            self._timer = None
        send_now()


_sender = _Sender()


def request_refresh() -> None:
    """Schedule one refresh call; no-op without a secret (local, tests)."""
    if not _secret():
        return
    _sender.request()


def send_now() -> bool:
    """POST the refresh. Fail-open: logs and returns False, never raises."""
    secret = _secret()
    if not secret:
        return False
    url = settings.frontend_url.rstrip("/") + "/revalidate.json"
    try:
        resp = httpx.post(
            url,
            json={"tags": list(TAGS)},
            headers={"x-revalidate-secret": secret},
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        logger.warning("page_revalidate: call failed: %s", type(exc).__name__)
        return False
    if resp.status_code != 200:
        logger.warning("page_revalidate: site answered %s", resp.status_code)
        return False
    return True


def install() -> None:
    """Register the listeners on every Session. Idempotent."""
    if not event.contains(Session, "after_flush", _after_flush):
        event.listen(Session, "after_flush", _after_flush)
        event.listen(Session, "after_commit", _after_commit)
        event.listen(Session, "after_rollback", _after_rollback)
