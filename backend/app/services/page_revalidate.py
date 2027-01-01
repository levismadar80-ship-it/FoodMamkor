# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC, the mypy line is added by Sapir (MEH-4637)
"""
Module:   page_revalidate
Purpose:  After a commit that changed what a business page shows, tell the
          site to drop its cached business pages, so the change is on the page
          seconds later while the pages stay cached for an hour otherwise.
Touches:  outbound HTTPS POST to {frontend_url}/revalidate.json (httpx), with
          the shared secret REVALIDATE_SECRET in a header, and outside
          production the host's bypass secret. No DB writes.
Does NOT: refresh one page by slug (one tag, «producers», covers them all:
          the listing, the category pages and every business page read it) ·
          retry a failed call (the hourly expiry is the fallback) · decide
          what is public — the table list below does, coarsely, by design.
Related:  frontend/app/revalidate.json/route.js (the receiver);
          frontend/lib/producer-cache.js (the tag and the hourly expiry);
          app/services/indexnow.py (the per-route ping this does NOT copy:
          a global listener cannot miss a write path).
History:  MEH-4637 (creation, cut Vercel ISR writes: a 60 s timer became an
          hour plus a refresh on change); 22/12/2026 a missing secret in
          production is an ops alert at boot, not a silent no-op; 24/12/2026
          staging passes the host's login wall, which had refused every call
          since the first one (MEH-4758).
"""

from __future__ import annotations

import logging
import os
import threading
from typing import Any

import httpx
from sqlalchemy import event, inspect
from sqlalchemy.orm import Session

from app.config import settings
from app.services import listing_cache  # MEH-3625
from app.services.ops_alert import report_ops_alert
from app.services.outbound_guard import is_production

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
        "group_buy_commits",  # the commit count on the page
        "registrations",  # spots left on an event or workshop
        "producer_posts",
        "producer_faqs",
        "producer_recipes",
        "producer_order_settings",
        "producer_order_windows",
        "rescue_offers",
        "retired_slugs",
        "kashrut_badge_requests",  # MEH-4467: certificates and «מי משגיח»
    }
)
TAGS = ("producers",)
DEBOUNCE_SECONDS = 5.0
TIMEOUT_SECONDS = 5.0
_FLAG = "meh4637_public_change"
_CONFIG_ERRORS = frozenset({301, 302, 307, 308, 401, 403, 404, 503})


def _secret() -> str:
    # Read from the environment, not Settings: one optional secret, read on
    # every send so a value set on Railway takes effect without a code change.
    return os.getenv("REVALIDATE_SECRET", "").strip()


def _refresh_headers(secret: str) -> dict[str, str]:
    """The refresh secret, and on staging the way past the host's login wall.

    Vercel answers 401 there before our route runs, so without its header no
    refresh ever reached staging (MEH-4758). Never sent in production, which
    has no wall. httpx does not follow redirects, so it stays on our own host.
    """
    headers = {"x-revalidate-secret": secret}
    bypass = os.getenv("VERCEL_AUTOMATION_BYPASS_SECRET", "").strip()
    if bypass and not is_production():
        headers["x-vercel-protection-bypass"] = bypass
    return headers


def touches_public(session: Session) -> bool:
    """True when the pending flush adds, changes or deletes a public row."""
    for obj in (*session.new, *session.deleted):
        table = getattr(obj, "__tablename__", None)
        # An invited owner's account is created already linked (MEH-4590).
        if table in PUBLIC_TABLES or (table == "users" and obj.producer_id):
            return True
    for obj in session.dirty:
        # MEH-4590: an owner who came or left puts «לניהול החנות» off or on the
        # page. Only that column: a sign-in also writes to `users`.
        if (
            getattr(obj, "__tablename__", None) == "users"
            and inspect(obj).attrs.producer_id.history.has_changes()
        ):
            return True
        if getattr(obj, "__tablename__", None) in PUBLIC_TABLES and session.is_modified(
            obj
        ):
            return True
    return False


# DO NOT let a listener raise: after_commit runs once the data is saved, and
# an exception there would turn a good save into a 500 (MEH-4637 review).
def _after_flush(session: Session, _ctx: Any) -> None:
    try:
        if not session.info.get(_FLAG) and touches_public(session):
            session.info[_FLAG] = True
    except Exception:
        logger.warning("page_revalidate: after_flush check failed", exc_info=True)


def _after_bulk(ctx: Any) -> None:
    """Query.update() / Query.delete() bypass the unit of work (no new/dirty)."""
    try:
        table = getattr(getattr(ctx.mapper, "local_table", None), "name", None)
        if table in PUBLIC_TABLES:
            ctx.session.info[_FLAG] = True
    except Exception:
        logger.warning("page_revalidate: bulk check failed", exc_info=True)


def _after_commit(session: Session) -> None:
    # MEH-4467: a savepoint's release fires this too, before the data is out.
    if session.in_nested_transaction():
        return
    try:
        if session.info.pop(_FLAG, False):
            request_refresh()
    except Exception:
        logger.warning("page_revalidate: could not schedule refresh", exc_info=True)


def _after_rollback(session: Session) -> None:
    # MEH-3625 review: a savepoint's rollback undoes one item, not the public
    # change flushed before it, which the outer commit still saves.
    if session.in_nested_transaction():
        return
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
            timer = threading.Timer(DEBOUNCE_SECONDS, self._fire)
            timer.daemon = True
            timer.start()  # may raise; then no timer is recorded
            self._timer = timer

    def _fire(self) -> None:
        with self._lock:
            self._timer = None
        send_now()


_sender = _Sender()


def request_refresh() -> None:
    """Schedule one refresh call; no-op without a secret (local, tests)."""
    listing_cache.clear()  # MEH-3625: our own copy first, secret or not
    if not _secret():
        return
    _sender.request()


def _refusal_level(resp: httpx.Response) -> int:
    """How loud a refusal is. A wrong secret or URL is an error, so it reaches
    Sentry instead of failing quietly for an hour.

    One is known and not ours: staging sits behind the host's login wall, which
    answers 401 or 403 before revalidate.json runs. To a call like ours it
    answers JSON too, with `error` as an object; our route's `error` is text.
    In production that wall would be a real fault, so there it stays an error.
    """
    if resp.status_code not in _CONFIG_ERRORS:
        return logging.WARNING
    if resp.status_code in (401, 403) and not is_production():
        try:
            body = resp.json()
        except ValueError:
            body = None
        if not (isinstance(body, dict) and isinstance(body.get("error"), str)):
            return logging.WARNING
    return logging.ERROR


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
            headers=_refresh_headers(secret),
            timeout=TIMEOUT_SECONDS,
        )
    except httpx.HTTPError as exc:
        logger.warning("page_revalidate: call failed: %s", type(exc).__name__)
        return False
    if resp.status_code != 200:
        logger.log(
            _refusal_level(resp), "page_revalidate: site answered %s", resp.status_code
        )
        return False
    return True


def report_missing_secret() -> bool:
    """In production, say out loud that no refresh will ever be sent.

    Without the secret every save is a silent no-op, and an owner's change
    reaches the public page up to an hour late. Production ran like that from
    the MEH-4637 release until 21/12/2026 with nothing in Sentry; only a wrong
    secret was reported. Returns True when it reported.
    """
    if _secret() or not is_production():
        return False
    # A warning, not an error: the SDK turns an error log into a second issue.
    logger.warning("page_revalidate: REVALIDATE_SECRET is not set in production")
    report_ops_alert(
        "missing-config",
        "REVALIDATE_SECRET",
        "REVALIDATE_SECRET is not set: business pages show a change up to an hour late",
    )
    return True


def install() -> None:
    """Register the listeners on every Session. Idempotent."""
    if not event.contains(Session, "after_flush", _after_flush):
        event.listen(Session, "after_flush", _after_flush)
        event.listen(Session, "after_commit", _after_commit)
        event.listen(Session, "after_rollback", _after_rollback)
        event.listen(Session, "after_bulk_update", _after_bulk)
        event.listen(Session, "after_bulk_delete", _after_bulk)
    # MEH-3625: the kept list pages are safe only once a save drops them.
    listing_cache.set_enabled(True)
