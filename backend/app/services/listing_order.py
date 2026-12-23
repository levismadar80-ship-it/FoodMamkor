"""The order of the public business list, by the sort the visitor picked.

Purpose:  the ORDER BY keys of GET /producers and the assistants' search for
          every sort that needs no origin: rating, daily, newest.
Does NOT: order by distance, or close the ties; both stay in
          producer_listing._build_base_queries.
"""

from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import String, cast, func, or_
from sqlalchemy.sql.elements import ColumnElement

from app.models import Producer
from app.services.producer_queries import weighted_rating_expr
from app.utils.clock import ISRAEL_TZ, israel_today

# The order when the visitor picked none (Sapir 23/12/2026): newest-first kept
# the businesses that joined first on page 2 for good.
SORT_DAILY = "daily"


def _daily_key(day: date) -> ColumnElement[Any]:
    """A shuffle of the businesses that holds for one Israel day.

    Hashing the id with the day gives every business a new place each day, and
    the same place to every visitor and every page of that day, so paging
    neither repeats a business nor skips one.
    """
    return func.md5(cast(Producer.id, String) + day.isoformat())


def _order_day(as_of: datetime | None) -> date:
    """A cursor walk keeps the order of the day it began (its `as_of`), also
    when it goes on after midnight. No cursor: today."""
    if as_of is None:
        return israel_today()
    aware = as_of if as_of.tzinfo else as_of.replace(tzinfo=timezone.utc)
    return aware.astimezone(ISRAEL_TZ).date()


def _rating_order() -> tuple[Any, ...]:
    # MEH-1483: rated first, NULL/unreviewed last, tiebreak reviews_count
    # DESC, then created_at DESC. The `unrated` key is a boolean order key
    # (FALSE < TRUE → rated first) — the portable nulls-last idiom this
    # codebase already uses instead of .nullslast() (see search.py:85-87).
    # MEH-2617: the primary key is the Bayesian average, not the raw mean,
    # so one 5.0 review no longer outranks a 4.8 from twelve.
    unrated = or_(
        Producer.avg_rating.is_(None),
        func.coalesce(Producer.reviews_count, 0) < 1,
    )
    return (
        unrated,
        weighted_rating_expr().desc(),
        Producer.reviews_count.desc(),
        Producer.created_at.desc(),
    )


def sort_order(sort: str | None, as_of: datetime | None) -> tuple[Any, ...]:
    """The keys for `sort`; anything but rating and daily is newest first."""
    if sort == "rating":
        return _rating_order()
    if sort == SORT_DAILY:
        return (_daily_key(_order_day(as_of)),)
    return (Producer.created_at.desc(),)
