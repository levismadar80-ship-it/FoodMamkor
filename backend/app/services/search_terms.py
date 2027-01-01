"""
Module:   search_terms (service)
Purpose:  MEH-4613 — «מה חיפשו כשמצאו אתכם»: per business and Israel month,
          the search terms whose /producers?q= list served it (`shown`), and
          for each term how many visitors then opened the business
          (`clicked`) and contacted it (`contacted`). Read back for the
          owner's insights card, rare terms as «פחות מ-5».
Touches:  producer_search_terms_monthly (upsert on a search; UPDATE only on a
          click or contact, in the caller's session and transaction).
Does NOT: store a term with a digit, «@» or «/» (a phone, an email, an
          address), create a row from a click or contact (the beacon's text
          only adds to a term a real search already stored), or decide who
          counts — the bot and owner gates for clicks live in
          analytics.record_analytics_event, which calls add_step.
          Accepted risk: anyone can post a beacon with a made-up term; it
          shows only to that business's owner, rare terms are hidden, and the
          same text could be typed into the real search box anyway.
Related:  routers/producers.py POST /producers/search-impressions (the
          browser's beacon calls record_shown: GET /producers is edge-cached
          and also fetched by the server render, so it cannot count) ·
          services/analytics.py (EventContext.search_term → add_step) ·
          frontend/components/ProducerCard.jsx (`?st=` on the card link) ·
          frontend/lib/contact-tracking.js (sends `st` back).
History:  MEH-4613 (creation, 11/12/2026).
"""

from __future__ import annotations

import logging
import re
import unicodedata
from collections.abc import Iterable
from datetime import date, timedelta
from typing import Any, Literal
from uuid import UUID

from sqlalchemy import delete, func, tuple_, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database import rollback_or_log
from app.models import ProducerSearchTermMonthly
from app.services.count_start import counted_day  # MEH-4467
from app.utils.clock import israel_today

logger = logging.getLogger(__name__)

TERM_MAX = 60
# A term searched fewer times than this in the month is shown as «פחות מ-5»,
# without its funnel: an exact small count can point at one person.
RARE_BELOW = 5
TOP_TERMS = 10
# MEH-4900: the beacon is open, so a business keeps at most this many different
# terms a month. A new one takes the place of the one searched least.
MAX_TERMS_PER_MONTH = 300
_UNSAFE = re.compile(r"[\d@/\\]")
_SPACES = re.compile(r"\s+")


def normalize_term(raw: Any) -> str | None:
    """The stored form of a search as typed, or None when it is not stored:
    empty, one character, or holding a digit, «@», «/» or «\\» anywhere in what
    was typed, also past the part that is kept."""
    if not isinstance(raw, str):
        return None
    # NFKC: full-width and superscript digits, «＠» and «／» read as plain ones.
    if _UNSAFE.search(unicodedata.normalize("NFKC", raw)):
        return None
    term = _SPACES.sub(" ", raw).strip().lower()[:TERM_MAX].strip()
    if len(term) < 2:
        return None
    return term


def _month_start(today: date | None = None) -> date:
    return (today or israel_today()).replace(day=1)


def _make_place(db: Session, ids: list[UUID], month: date, term: str) -> None:
    """In each business whose month is full and does not hold this term, drop
    the term searched least. The top ten the owner sees stays."""
    row = ProducerSearchTermMonthly
    full = [
        pid
        for (pid,) in db.query(row.producer_id)
        .filter(row.producer_id.in_(ids), row.month == month)
        .group_by(row.producer_id)
        .having(
            func.count() >= MAX_TERMS_PER_MONTH,
            func.count().filter(row.term == term) == 0,
        )
    ]
    if not full:
        return
    least = (
        db.query(row.producer_id, row.term)
        .filter(row.producer_id.in_(full), row.month == month)
        .distinct(row.producer_id)
        .order_by(row.producer_id, row.shown, row.term.desc())
        .all()
    )
    db.execute(
        delete(row).where(
            row.month == month,
            tuple_(row.producer_id, row.term).in_([tuple(r) for r in least]),
        )
    )


def record_shown(db: Session, producer_ids: Iterable[UUID], raw_term: Any) -> None:
    """Add one `shown` for each business on a page of search results. Commits;
    never raises (a failure is rolled back and the list is served anyway)."""
    term = normalize_term(raw_term)
    ids = list(dict.fromkeys(producer_ids))
    if term is None or not ids:
        return
    month = _month_start()
    try:
        _make_place(db, ids, month, term)
        stmt = insert(ProducerSearchTermMonthly).values(
            [
                {"producer_id": pid, "month": month, "term": term, "shown": 1}
                for pid in ids
            ]
        )
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["producer_id", "month", "term"],
                set_={"shown": ProducerSearchTermMonthly.shown + 1},
            )
        )
        db.commit()
    except Exception as exc:  # noqa: BLE001 — telemetry is fail-open by design
        logger.warning("[SEARCH-TERMS] shown not counted: %s", type(exc).__name__)
        rollback_or_log(db, "search terms")


def add_step(
    db: Session, producer_id: UUID, raw_term: Any, step: Literal["clicked", "contacted"]
) -> None:
    """Add one `clicked` or `contacted` to this month's row for the term, if
    a search already made it. No insert, no commit: it rides the caller's
    transaction (record_analytics_event)."""
    term = normalize_term(raw_term)
    if term is None:
        return
    column = getattr(ProducerSearchTermMonthly, step)
    db.execute(
        update(ProducerSearchTermMonthly)
        .where(
            ProducerSearchTermMonthly.producer_id == producer_id,
            ProducerSearchTermMonthly.month == _month_start(),
            ProducerSearchTermMonthly.term == term,
        )
        .values({step: column + 1})
    )


def _month_terms(db: Session, producer_id: UUID, month: date) -> list[dict[str, Any]]:
    rows = (
        db.query(ProducerSearchTermMonthly)
        .filter(
            ProducerSearchTermMonthly.producer_id == producer_id,
            ProducerSearchTermMonthly.month == month,
            # A month that began before the clean start mixes both.
            counted_day(ProducerSearchTermMonthly.month),
        )
        .order_by(
            ProducerSearchTermMonthly.shown.desc(), ProducerSearchTermMonthly.term
        )
        .limit(TOP_TERMS)
        .all()
    )
    out: list[dict[str, Any]] = []
    for row in rows:
        if row.shown < RARE_BELOW:
            out.append({"term": row.term, "rare": True})
        else:
            out.append(
                {
                    "term": row.term,
                    "shown": row.shown,
                    "clicked": row.clicked,
                    "contacted": row.contacted,
                }
            )
    return out


def search_terms_summary(
    db: Session, producer_id: UUID, today: date | None = None
) -> dict[str, list[dict[str, Any]]]:
    """This month's and last month's top terms, most searched first. A term
    with fewer than RARE_BELOW searches carries only `rare: true`."""
    this_month = _month_start(today)
    last_month = (this_month - timedelta(days=1)).replace(day=1)
    return {
        "this_month": _month_terms(db, producer_id, this_month),
        "last_month": _month_terms(db, producer_id, last_month),
    }
