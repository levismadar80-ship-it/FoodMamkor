"""
Module:   rescue_schedule
Purpose:  Turn each pickup point's weekly routine into ordinary rescue_offers
          rows for the days buyers can reserve (today and tomorrow), and keep
          the routine itself: save, remove, skip a day.
Touches:  producer_locations.rescue_schedule (read, write), rescue_offers
          (insert only).
Does NOT: email anyone. Cancelling a day that is already published goes
          through rescue_writes.cancel_whole_offer and the router's buyer
          email, exactly as a hand cancel does. It also does not decide the
          pilot towns (passed in as `in_pilot`, like publish_offer).
Related:  app/schemas/rescue_schedule.py (the JSON shape) ·
          app/services/rescue_writes.py:193 publish_offer (the same rules for a
          bag published by hand) · app/startup.py _run_rescue_schedule_job
History:  MEH-3703 (creation); Refs MEH-4467 (no bag on the business's
          vacation or closed dates: she had to set the same holiday twice)
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from datetime import date, datetime, time, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session, selectinload

from app import pricing
from app.models.models import Producer, ProducerLocation, RescueOffer
from app.models.product_orders import ProducerOrderSettings
from app.models.utc_datetime import as_utc
from app.schemas.rescue_schedule import (
    HOLIDAY_DAYS_AHEAD,
    HOLIDAY_FIRST_DAY,
    SKIP_DAYS_AHEAD,
    RescueScheduleIn,
    RescueScheduleStored,
    weekday_bit,
)
from app.services.capabilities import billing_state, paid_tools_open
from app.services.hebrew_calendar import rest_windows
from app.services.product_order_menu import closed_days as business_closed_days
from app.services.rescue_reads import RESERVE_CLOSES_BEFORE_END, reserve_days
from app.services.rescue_writes import lock_offer_publishing
from app.utils.clock import ISRAEL_TZ

log = logging.getLogger(__name__)


def _routine_wall_clock_utc(day: date, hhmm: str) -> datetime:
    """An Israel wall-clock time on `day`, as the naive UTC the columns store.
    zoneinfo applies the offset of that date, so a DST switch moves nothing."""
    hours, minutes = (int(part) for part in hhmm.split(":"))
    local = datetime.combine(day, time(hours, minutes), tzinfo=ISRAEL_TZ)
    return local.astimezone(timezone.utc)


def stored(location: ProducerLocation) -> RescueScheduleStored | None:
    """The point's routine, or None. A stored value that no longer validates
    (a bound tightened later) reads as no routine rather than a crash."""
    raw = location.rescue_schedule
    if not raw:
        return None
    try:
        return RescueScheduleStored.model_validate(raw)
    except ValueError:
        log.warning("[RESCUE-SCHEDULE] unreadable routine location=%s", location.id)
        return None


def _bag_for(
    location: ProducerLocation, routine: RescueScheduleStored, day: date
) -> RescueOffer:
    plan = routine.plan_for(day)
    start = _routine_wall_clock_utc(day, plan.pickup_start)
    return RescueOffer(
        producer_location_id=location.id,
        date=day,
        qty_total=plan.qty,
        qty_left=plan.qty,
        price_agorot=routine.price_agorot,
        value_min_agorot=routine.value_min_agorot,
        value_max_agorot=routine.value_max_agorot,
        pickup_start=start,
        pickup_end=_routine_wall_clock_utc(day, plan.pickup_end),
        cancel_until=start - timedelta(minutes=routine.cancel_minutes),
        status="active",
    )


def _due_days(routine: RescueScheduleStored, today: date) -> list[date]:
    first, last = reserve_days(today)
    days = [first + timedelta(days=n) for n in range((last - first).days + 1)]
    return [
        day
        for day in days
        if routine.weekdays & weekday_bit(day) and day not in routine.skip_dates
    ]


def _keeps_shabbat(db: Session, producer_id: Any) -> bool:
    """The business's own «שומרי שבת» switch (order settings, MEH-3296). No
    settings row reads as not observant, as product orders read it."""
    return bool(
        db.query(ProducerOrderSettings.shabbat_observant)
        .filter(ProducerOrderSettings.producer_id == producer_id)
        .scalar()
    )


def _window_touches_rest(day: date, routine: RescueScheduleStored) -> bool:
    """MEH-4423: does the day's pickup window touch Shabbat or a festival?
    Same rest windows as product-order slots (hebrew_calendar.rest_windows:
    14:00 on the eve to 21:00 on the day, Israel clock)."""
    plan = routine.plan_for(day)
    start = datetime.combine(day, time.fromisoformat(plan.pickup_start))
    end = datetime.combine(day, time.fromisoformat(plan.pickup_end))
    return any(
        start < closes and end > opens for opens, closes in rest_windows(day, day)
    )


def no_bag_days(
    db: Session,
    location: ProducerLocation,
    routine: RescueScheduleStored,
    first: date,
    last: date,
) -> list[date]:
    """The routine's own days from `first` to `last` on which no bag goes up
    although nobody skipped them. The publisher and the dashboard both ask
    here, so the screen never promises a bag the job leaves out:
    - Shabbat, a festival or the eve's rest time, for a business that keeps it
      (MEH-4423: a festival on a Tuesday is the case a weekday tick cannot avoid);
    - a day the business is closed by its own calendar: a vacation, «סגור
      זמנית», a date marked closed in the special hours (the same reading as
      product orders), or a day before it opens."""
    producer: Producer = location.producer
    observant = _keeps_shabbat(db, producer.id)
    closed = business_closed_days(producer)
    opens = producer.opening_date
    days = [first + timedelta(days=n) for n in range((last - first).days + 1)]
    return [
        day
        for day in days
        if routine.weekdays & weekday_bit(day)
        and (
            closed.covers(day)
            or (opens is not None and day < opens)
            or (observant and _window_touches_rest(day, routine))
        )
    ]


def can_host(
    db: Session, location: ProducerLocation, in_pilot: Callable[[str | None], bool]
) -> bool:
    """The rules a hand-published bag passes, read as yes/no: an approved
    business that sells (not an organizer), an exact address, a pilot town, and the paid tool open (the
    `bags_open` gate; always open while billing is off)."""
    producer: Producer | None = location.producer
    return bool(
        producer is not None
        and producer.status == "approved"
        and producer.kind == "producer"  # MEH-4503: an organizer sells nothing
        and location.location_precision == "exact"
        and in_pilot(location.city)  # type: ignore[arg-type]
        and (
            not pricing.billing_is_on()
            or paid_tools_open(billing_state(db, producer.id))
        )
    )


def cancelled_days_in_reach(db: Session, location_id: Any, today: date) -> list[date]:
    """The days in reach (today, tomorrow) that have a bag that is not up: a
    cancelled one. The routine never republishes them."""
    first, last = reserve_days(today)
    rows = (
        db.query(RescueOffer.date)
        .filter(
            RescueOffer.producer_location_id == location_id,
            RescueOffer.date >= first,
            RescueOffer.date <= last,
            RescueOffer.status != "active",
            # MEH-4421: a cancelled single item is not a cancelled bag day.
            RescueOffer.item_name.is_(None),
        )
        .distinct()
        .all()
    )
    return sorted(day for (day,) in rows)


def _has_offer(db: Session, location_id: Any, day: date) -> bool:
    """Any offer on that day, cancelled ones included: a day the business
    cancelled by hand must not come back on the next run."""
    return (
        db.query(RescueOffer.id)
        .filter(
            RescueOffer.producer_location_id == location_id,
            RescueOffer.date == day,
            # MEH-4421: single items share the table; only a bag blocks the
            # routine bag of that day.
            RescueOffer.item_name.is_(None),
        )
        .first()
        is not None
    )


def publish_due(
    db: Session,
    *,
    today: date,
    now: datetime,
    in_pilot: Callable[[str | None], bool],
    location_id: UUID | None = None,
) -> int:
    """Publish every scheduled day that has no bag yet; commits. Returns how
    many bags were published. Safe to run again: a day with any offer is left
    alone. `location_id` limits the run to one point (a save on the page)."""
    now = as_utc(now)
    lock_offer_publishing(db)
    query = (
        db.query(ProducerLocation)
        .options(selectinload(ProducerLocation.producer))
        .filter(ProducerLocation.rescue_schedule.isnot(None))
    )
    if location_id is not None:
        query = query.filter(ProducerLocation.id == location_id)
    published = 0
    for location in query.all():
        # One savepoint per point: anything that goes wrong at one point is
        # logged and skipped, and every other business still gets its bags.
        try:
            with db.begin_nested():
                # Re-read under the point's row lock: a skip or save committed
                # since the list was loaded must count (the skip route holds
                # the same lock while it writes).
                db.refresh(location, with_for_update=True)
                routine = stored(location)
                if (
                    routine is None
                    or routine.paused
                    or not can_host(db, location, in_pilot)
                ):
                    continue
                published += _publish_point(db, location, routine, today, now)
        except Exception:  # noqa: BLE001 — one point must never stop the run
            log.exception("[RESCUE-SCHEDULE] publish failed location=%s", location.id)
    db.commit()
    return published


def _publish_point(
    db: Session,
    location: ProducerLocation,
    routine: RescueScheduleStored,
    today: date,
    now: datetime,
) -> int:
    count = 0
    left_out = no_bag_days(db, location, routine, *reserve_days(today))
    for day in _due_days(routine, today):
        if day in left_out:
            continue
        bag = _bag_for(location, routine, day)
        # Not offered: a window whose reserve cut-off passed (nobody could
        # take it), or one a clock change folded to nothing (an hour that does
        # not exist that night).
        if (
            bag.pickup_end <= bag.pickup_start
            or bag.pickup_end <= now + RESERVE_CLOSES_BEFORE_END
            or _has_offer(db, location.id, day)
        ):
            continue
        db.add(bag)
        db.flush()
        count += 1
    return count


def _raw_skips(location: ProducerLocation) -> list[date]:
    """The skipped days of a routine that no longer validates, so a save that
    replaces it does not silently bring those days back."""
    raw = location.rescue_schedule
    out: list[date] = []
    values: list[Any] = (
        list(raw.get("skip_dates") or []) if isinstance(raw, dict) else []
    )
    for value in values:
        try:
            out.append(date.fromisoformat(str(value)))
        except ValueError:
            continue
    return out


def save_routine(
    location: ProducerLocation, body: RescueScheduleIn, today: date
) -> None:
    """Write the routine, keeping the skipped days that are still ahead."""
    old = stored(location)
    skips = [d for d in (old.skip_dates if old else _raw_skips(location)) if d >= today]
    location.rescue_schedule = RescueScheduleStored(  # type: ignore[assignment]
        **body.model_dump(), skip_dates=skips
    ).model_dump(mode="json")


def set_skip(
    location: ProducerLocation, day: date, *, skip: bool, today: date
) -> RescueScheduleStored:
    """Add or remove one skipped day; past days are dropped on every write.
    Raises ValueError for a day outside today … today + SKIP_DAYS_AHEAD or a
    point with no routine."""
    routine = stored(location)
    if routine is None:
        raise ValueError("אין לוח שבועי בנקודה הזאת")
    if not today <= day <= today + timedelta(days=SKIP_DAYS_AHEAD):
        raise ValueError("אפשר לדלג רק על יום בשבועיים הקרובים")
    skips = {d for d in routine.skip_dates if d >= today}
    if skip:
        skips.add(day)
    else:
        skips.discard(day)
    routine.skip_dates = sorted(skips)
    location.rescue_schedule = routine.model_dump(mode="json")  # type: ignore[assignment]
    return routine


def check_skip_range(start: date, end: date, today: date) -> None:
    """ValueError for a holiday range that starts before the day after
    tomorrow or ends past HOLIDAY_DAYS_AHEAD (checked once per request, so a
    business with no point gets the same answer)."""
    if start < today + timedelta(days=HOLIDAY_FIRST_DAY):
        raise ValueError(
            "על היום ועל מחר מדלגים במסך «סלי הפתעה». כאן בוחרים ימים ממחרתיים והלאה"
        )
    if end > today + timedelta(days=HOLIDAY_DAYS_AHEAD):
        raise ValueError("אפשר לקבוע חג או חופשה עד ארבעה חודשים קדימה")


def set_skip_range(
    location: ProducerLocation,
    start: date,
    end: date,
    *,
    skip: bool,
    today: date,
) -> RescueScheduleStored | None:
    """Skip (or bring back) every day from `start` to `end`, a holiday or a
    vacation. The days the routine does not work on are stored too: a weekday
    added to it later is inside the same vacation. None for a point with no routine (left untouched). Raises
    ValueError for a range that starts before the day after tomorrow or ends
    past HOLIDAY_DAYS_AHEAD: no bag in it can be up yet, so nothing is
    cancelled and no reservation is touched."""
    check_skip_range(start, end, today)
    routine = stored(location)
    if routine is None:
        return None
    skips = {d for d in routine.skip_dates if d >= today}
    day = start
    while day <= end:
        if skip:
            skips.add(day)
        else:
            skips.discard(day)
        day += timedelta(days=1)
    routine.skip_dates = sorted(skips)
    location.rescue_schedule = routine.model_dump(mode="json")  # type: ignore[assignment]
    return routine
