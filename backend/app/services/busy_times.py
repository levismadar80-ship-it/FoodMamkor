"""
Module:   busy_times (service)
Purpose:  MEH-4621 — «מתי מחפשים אתכם» on the insights page: over the last 4
          full weeks (28 Israel days), page views and contacts for one business by day of the
          week, and the 3-hour stretch of the day with the most views, all in
          Israel time. So the owner knows when to answer fast and when to post.
Does NOT: store anything (reads the raw rows already kept 90 days), count a
          visitor twice in one day (unique_views_count, MEH-160), or compare
          with other businesses.
Related:  services/analytics.py (israel_day_of, unique_views_count) ·
          routers/producer_me_analytics (`busy_times`) · frontend
          components/producer/BusyTimesCard.jsx.
History:  MEH-4621 (creation, 11/12/2026).

Contacts are WhatsApp taps plus other contact taps, counted raw: the same
unit as the page's contact numbers (producer_me_analytics, MEH-160 note).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy import extract, func
from sqlalchemy.orm import Session

from app.market import MARKET
from app.models.utc_datetime import market_wall_clock
from app.models import ContactClick, ProducerPageView, ProducerWhatsAppClick
from app.services.analytics import israel_day_of, unique_views_count
from app.services.count_start import comparable  # MEH-4467
from app.utils.clock import ISRAEL_TZ, israel_today

# Four whole weeks, so every weekday is counted the same number of times
# (30 days would count two weekdays five times and lean the bars toward them).
WINDOW_DAYS = 28
MIN_VIEWS = 50  # under this the card is hidden: too few to read a pattern
SPAN_HOURS = 3  # the busiest stretch the line names


class Day(TypedDict):
    weekday: int  # 0 = Sunday … 6 = Saturday (Postgres dow)
    views: int
    contacts: int


class BusyTimes(TypedDict):
    days: list[Day]
    top_weekday: int
    top_from_hour: int
    top_to_hour: int  # exclusive, 0–24


def _israel_wall_clock(col: Any) -> Any:
    """An instant column as the market's wall-clock time."""
    return market_wall_clock(col, MARKET.time_zone)


def _window_start_utc() -> datetime:
    first = israel_today() - timedelta(days=WINDOW_DAYS - 1)
    return (
        datetime.combine(first, datetime.min.time(), tzinfo=ISRAEL_TZ)
        .astimezone(timezone.utc)
        .replace(tzinfo=None)
    )


def best_span(hourly: dict[int, int], span: int = SPAN_HOURS) -> int:
    """Start hour of the `span`-hour stretch with the most views. Stays inside
    one day (no 23:00–02:00); the earliest wins a tie."""
    best_start, best = 0, -1
    for start in range(0, 24 - span + 1):
        total = sum(hourly.get(h, 0) for h in range(start, start + span))
        if total > best:
            best_start, best = start, total
    return best_start


def busy_times(db: Session, producer_id: UUID) -> BusyTimes | None:
    """None under MIN_VIEWS views in the window, or while the window reaches
    back before the clean count (the card hides)."""
    try:
        since = _window_start_utc()
        # MEH-4467: with part of the four weeks not counted, the weekday the
        # count began on would come up more often and win.
        if not comparable(since):
            return None
        day = israel_day_of(ProducerPageView.created_at)
        dow = extract("dow", _israel_wall_clock(ProducerPageView.created_at))
        hour = extract("hour", _israel_wall_clock(ProducerPageView.created_at))
        in_window = (
            ProducerPageView.producer_id == producer_id,
            ProducerPageView.created_at >= since,
        )
        views_by_dow = {
            int(d): int(n)
            for d, n in db.query(dow, unique_views_count(day))
            .filter(*in_window)
            .group_by(dow)
            .all()
        }
        if sum(views_by_dow.values()) < MIN_VIEWS:
            return None
        # Unique per visitor and day WITHIN each hour, then summed over a span:
        # a visitor seen at 9:00 and 10:00 counts in both hours. Accepted: it
        # only decides which stretch is named, never a number shown.
        views_by_hour = {
            int(h): int(n)
            for h, n in db.query(hour, unique_views_count(day))
            .filter(*in_window)
            .group_by(hour)
            .all()
        }

        contacts: dict[int, int] = {}
        for model in (ProducerWhatsAppClick, ContactClick):
            cdow = extract("dow", _israel_wall_clock(model.clicked_at))
            rows = (
                db.query(cdow, func.count(model.id))
                .filter(model.producer_id == producer_id, model.clicked_at >= since)
                .group_by(cdow)
                .all()
            )
            for d, n in rows:
                contacts[int(d)] = contacts.get(int(d), 0) + int(n)

        days: list[Day] = [
            {
                "weekday": d,
                "views": views_by_dow.get(d, 0),
                "contacts": contacts.get(d, 0),
            }
            for d in range(7)
        ]
        top_weekday = max(range(7), key=lambda d: (views_by_dow.get(d, 0), -d))
        start = best_span(views_by_hour)
        return {
            "days": days,
            "top_weekday": top_weekday,
            "top_from_hour": start,
            "top_to_hour": start + SPAN_HOURS,
        }
    except Exception:  # noqa: BLE001 — an insights extra never breaks the page
        # A failed statement aborts the Postgres transaction; roll back so the
        # rest of the analytics payload can still be read.
        db.rollback()
        return None


__all__ = ["BusyTimes", "best_span", "busy_times"]
