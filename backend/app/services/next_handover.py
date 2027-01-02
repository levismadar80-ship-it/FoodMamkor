"""
Module:   next_handover
Purpose:  The coming pickup or delivery dates of one pickup point or one
          delivery area, each with the moment it stops taking orders, so the
          business page, the WhatsApp message and «הימים הקרובים» show one
          date that skips festivals, the owner's closed dates and her vacation.
Touches:  Nothing. Pure functions of (days, cutoff, closed days, now); the
          caller passes `now`.
Does NOT: build site-order slots (services/product_order_slots.py does, from
          `producer_order_windows`), and does NOT choose among the dates: a
          business page is cached, so the browser takes the first date whose
          `open_until` is still ahead of its own clock
          (frontend/lib/next-delivery.js `nextDeliveryDate`).
Related:  frontend/lib/next-delivery.js (the same rule, MEH-3485 / MEH-3512),
          frontend/lib/order-window-status.js getSingleOrderCutoff (ported
          below), services/product_order_menu.py closed_days,
          services/hebrew_calendar.py festival_days,
          services/chat_business_extras.py next_delivery (reads it here),
          services/order_cutoffs.py (the same moment closes site orders),
          tests/test_next_handover.py + tests/fixtures/next_handover_cases.json
          (read by vitest too).
History:  MEH-4166 (creation; delivery days and pickup points, stage 2a).

The rule, the one posted to Sapir 20/11 for «המשלוח הבא»:
  - with one clear order cutoff (a row's own, else the business window's only
    open day), a date is open until the latest cutoff on or before it;
  - with none, a date is open until 00:00 of that date (never today);
  - a festival day, a date the owner closed in `special_hours`, a day of her
    vacation and a day before the business opens are never offered. Shabbat is
    not skipped: a Saturday is offered only when the owner chose it as a day.
"""

import logging
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from app.schemas.schemas import DELIVERY_DAYS
from app.services.hebrew_calendar import festival_days
from app.services.product_order_slots import ClosedDays, israel_weekday
from app.utils.weekdays import DAY_KEYS
from app.utils.clock import ISRAEL_TZ

# Enough for a weekly day to appear three times past a two-week vacation.
HORIZON_DAYS = 35
UPCOMING_COUNT = 3
logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class Cutoff:
    weekday: int  # 0 = Sunday ... 6 = Saturday
    close: time


def _parse_hhmm(value: Any) -> time | None:
    try:
        hours, minutes = str(value).split(":")[:2]
        return time(int(hours), int(minutes))
    except (TypeError, ValueError):
        return None


def row_cutoff(day: str | None, close: str | None) -> Cutoff | None:
    """A row's own cutoff (`order_cutoff_day` + `order_cutoff_time`), or None
    when it states none or half of one (cutoffOfRow in next-delivery.js)."""
    if day not in DELIVERY_DAYS:
        return None
    parsed = _parse_hhmm(close)
    return Cutoff(DELIVERY_DAYS.index(day), parsed) if parsed else None


def _cutoff_ranges(entry: Any) -> list[tuple[time, time]]:
    items = entry if isinstance(entry, list) else [entry] if entry else []
    found = []
    for item in items:
        if not isinstance(item, dict):
            continue
        opens, closes = _parse_hhmm(item.get("open")), _parse_hhmm(item.get("close"))
        if opens and closes and closes > opens:
            found.append((opens, closes))
    return sorted(found)


def window_cutoff(order_window: dict[str, Any] | None) -> Cutoff | None:
    """The business window's cutoff when exactly one day is open: its last
    close (getSingleOrderCutoff, MEH-1646 / MEH-1869). Two open days → None."""
    if not isinstance(order_window, dict):  # a legacy JSONB list or string
        return None
    found = None
    for index, key in enumerate(DAY_KEYS):
        ranges = _cutoff_ranges(order_window.get(key))
        if not ranges:
            continue
        if found:
            return None
        found = Cutoff(index, ranges[-1][1])
    return found


def open_until(day: date, cutoff: Cutoff | None) -> datetime:
    """The moment orders for `day` close, in UTC."""
    if cutoff is None:
        local = datetime.combine(day, time(0, 0))
    else:
        back = (israel_weekday(day) - cutoff.weekday) % 7
        local = datetime.combine(day - timedelta(days=back), cutoff.close)
    return local.replace(tzinfo=ISRAEL_TZ).astimezone(UTC)


def offered_on(
    day: date, cutoff: Cutoff | None, closed: ClosedDays, now: datetime
) -> bool:
    """Whether a row that hands over on this weekday still does on this date:
    not closed, not a festival, and its orders are still open."""
    if closed.covers(day) or day in festival_days(day.year):
        return False
    return open_until(day, cutoff) > now.astimezone(UTC)


def upcoming_dates(
    days: list[str] | None,
    cutoff: Cutoff | None,
    closed: ClosedDays,
    now: datetime,
    count: int = UPCOMING_COUNT,
) -> list[dict[str, str]]:
    """The next `count` dates of a row, each `{date, open_until}`: `date` the
    Israel calendar day, `open_until` the UTC instant (ISO, Z) after which an
    order no longer makes it."""
    wanted = {DELIVERY_DAYS.index(d) for d in days or [] if d in DELIVERY_DAYS}
    if not wanted or closed.open_ended:
        return []
    today = now.astimezone(ISRAEL_TZ).date()
    found: list[dict[str, str]] = []
    for offset in range(HORIZON_DAYS):
        day = today + timedelta(days=offset)
        if israel_weekday(day) not in wanted:
            continue
        if not offered_on(day, cutoff, closed, now):
            continue
        found.append(
            {
                "date": day.isoformat(),
                "open_until": open_until(day, cutoff).strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        )
        if len(found) == count:
            break
    return found


def attach_upcoming(result: Any, producer: Any, now: datetime) -> None:
    """Fill `upcoming` on the pickup points and delivery areas of a business
    page payload. A row's own cutoff wins over the business window's.

    Fail-open: a surprise here leaves `upcoming` unset (the browser computes
    the date as before) instead of failing the whole business page."""
    try:
        _attach(result, producer, now)
    except Exception:  # noqa: BLE001 — never 500 the page over a date line
        logger.exception(
            "attach_upcoming failed for producer %s", getattr(producer, "id", None)
        )


def attach_pickup_dates(producers: list[Any], now: datetime) -> None:
    """`upcoming` on the pickup points of listing rows (MEH-4821): the map's
    card names the next pickup, and must skip what the page skips. Set on the
    ORM rows, where it is no column, and read from there by the schema."""
    for producer in producers:
        try:
            _attach_points(producer.locations, producer, now)
        except Exception:  # noqa: BLE001 — never 500 the list over a date line
            logger.exception(
                "attach_pickup_dates failed for producer %s",
                getattr(producer, "id", None),
            )


def _attach(result: Any, producer: Any, now: datetime) -> None:
    dates = _attach_points(result.locations, producer, now)
    for area in result.delivery_areas:
        own = row_cutoff(area.order_cutoff_day, area.order_cutoff_time)
        area.upcoming = dates(area.delivery_days, own)


def _attach_points(locations: Any, producer: Any, now: datetime) -> Any:
    """Fill the pickup points; returns the function that answers for a row."""
    # Late import: product_order_menu imports the ORM models.
    from app.schemas.catalog import UpcomingHandover
    from app.services.order_places import ORDER_POINT_KINDS  # MEH-4206
    from app.services.product_order_menu import closed_days

    closed = closed_days(producer)
    business = window_cutoff(producer.order_window)

    def dates(days: list[str] | None, own: Cutoff | None) -> list[UpcomingHandover]:
        # The schema's own type, not dicts: a dict in a model field serializes
        # with a Pydantic warning on every business page (MEH-4467).
        found = upcoming_dates(days, own or business, closed, now)
        return [UpcomingHandover(**d) for d in found]

    for loc in locations:
        if loc.kind in ORDER_POINT_KINDS:
            own = row_cutoff(loc.order_cutoff_day, loc.order_cutoff_time)
            loc.upcoming = dates(loc.pickup_days, own)
    return dates
