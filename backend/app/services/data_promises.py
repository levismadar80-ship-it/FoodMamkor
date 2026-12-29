"""
Module:   data_promises
Purpose:  Each night, read the live data and count the places where a promise
          the site makes to people does not hold: more sign-ups than places, a
          free place nobody waiting was told about, a person with a place who
          got no reminder for today's date, more joiners than a group buy
          allows. The same promises tests/test_signup_sequences.py checks after
          every step; here they are checked on what really happened.
Touches:  reads events, experiences, registrations, group_buys,
          group_buy_commits; nothing else. The job runs in a READ ONLY
          transaction, so a mistake here can never change a row.
          Sentry (one ops_alert warning per broken promise) via
          services/ops_alert.py.
Does NOT: fix anything, or email anyone: it reports. Does NOT put a name,
          phone, email or a person's row id in the alert: only how many, and
          the ids of the events, workshops or group buys (pages anyone can
          open). Does NOT check a recurring workshop's free places (each date
          has its own count, services/experience_sessions.py) or orders and
          money (not yet). Does NOT run outside production (staging holds
          test data) and sends nothing when Sentry is off: it logs instead.
Related:  tests/test_signup_sequences.py (the same promises, on made-up
          sequences); services/registration_waitlist.py:places_to_offer and
          OFFER_STANDS; services/registration_reminders.py:_due;
          services/job_staleness.py (the same "report, never act" shape).
History:  MEH-4467 (creation, 27/12/2026: the 27/12 handover's 47 bugs; the
          practice of Slack's and Stripe's nightly consistency checks).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, GroupBuy, GroupBuyCommit, Registration
from app.services.ops_alert import report_ops_alert
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

logger = logging.getLogger(__name__)

#: The Sentry tag value; the daily Claude check searches ops_alert by kind.
ALERT_KIND = "data_promise"
#: An alert names at most this many pages; the count is always the full one.
MAX_IDS = 20
#: A waiting person counts as overlooked only after this long, so a sign-up
#: that is being cancelled and offered right now is not caught mid-way.
GRACE = timedelta(hours=1)
#: The evening-before reminder goes out on the eve at 12:00 at the earliest
#: (Friday, services/hebrew_calendar.py); someone who signed up after that
#: hour is not owed one.
EVE_FIRST_RUN = time(12, 0)
#: How long a waitlist offer counts as standing (registration_waitlist).
OFFER_STANDS = timedelta(hours=24)


@dataclass
class Broken:
    """One promise: how many places break it, and the pages (ids) where."""

    name: str
    count: int = 0
    item_ids: list[str] = field(default_factory=list)

    def add(self, item_id: UUID | str) -> None:
        self.count += 1
        if len(self.item_ids) < MAX_IDS and str(item_id) not in self.item_ids:
            self.item_ids.append(str(item_id))


def _israel_start(day: date) -> datetime:
    return datetime.combine(day, time(0, 0), tzinfo=ISRAEL_TZ)


def over_the_limit(db: Session, today: date) -> Broken:
    """Site sign-ups (sum of party sizes) above the item's places, for any
    occasion today or later. Per date on a workshop with dates."""
    out = Broken("signups_over_the_limit")
    for column, model in (
        (Registration.event_id, Event),
        (Registration.experience_id, Experience),
    ):
        rows = (
            db.query(column, func.sum(Registration.party_size), model.max_participants)
            .join(model, column == model.id)
            .filter(
                Registration.status == "registered",
                model.max_participants.isnot(None),
                or_(
                    Registration.session_date >= today,
                    (Registration.session_date.is_(None)) & (model.event_date >= today),
                ),
            )
            .group_by(
                column,
                Registration.session_date,
                Registration.session_time,
                model.max_participants,
            )
            .all()
        )
        for item_id, taken, cap in rows:
            if int(taken) > int(cap):
                out.add(item_id)
    return out


def _waiting_unoffered(
    db: Session, column: Any, item_id: UUID, free: int, before: datetime
) -> bool:
    found = (
        db.query(Registration.id)
        .filter(
            column == item_id,
            Registration.status == "waitlisted",
            Registration.waitlist_offered_at.is_(None),
            Registration.party_size <= free,
            Registration.created_at < before,
        )
        .first()
    )
    return found is not None


def _offered_lately(db: Session, column: Any, item_id: UUID, since: datetime) -> bool:
    found = (
        db.query(Registration.id)
        .filter(column == item_id, Registration.waitlist_offered_at >= since)
        .first()
    )
    return found is not None


def free_place_not_offered(db: Session, today: date) -> Broken:
    """An open item with a free place, someone waiting whose party fits it,
    and no offer standing (none in the last OFFER_STANDS). Recurring
    workshops are left out (Does NOT)."""
    out = Broken("free_place_not_offered")
    now = utc_now()
    sources: tuple[tuple[Any, Any, tuple[Any, ...]], ...] = (
        (Registration.event_id, Event, ()),
        (
            Registration.experience_id,
            Experience,
            (Experience.is_recurring.isnot(True), Experience.status == "approved"),
        ),
    )
    for column, model, extra in sources:
        items = (
            db.query(model)
            .filter(
                model.is_active.is_(True),
                model.registration_method == "site_form",
                model.max_participants.isnot(None),
                model.event_date > today,
                *extra,
            )
            .all()
        )
        for item in items:
            taken = (
                db.query(func.coalesce(func.sum(Registration.party_size), 0))
                .filter(column == item.id, Registration.status == "registered")
                .scalar()
            )
            free = (
                int(item.max_participants)
                - int(taken)
                - int(item.participants_count or 0)
            )
            if free <= 0:
                continue
            if _offered_lately(db, column, item.id, now - OFFER_STANDS):
                continue
            if _waiting_unoffered(db, column, item.id, free, now - GRACE):
                out.add(item.id)
    return out


def reminder_missing(db: Session, today: date) -> Broken:
    """Someone holding a place for today who signed up before the first
    evening run and has no reminder stamped on the eve: none at all, or one
    stamped on an earlier day, which was for an earlier date."""
    out = Broken("reminder_missing_for_today")
    eve = today - timedelta(days=1)
    signed_before = datetime.combine(eve, EVE_FIRST_RUN, tzinfo=ISRAEL_TZ)
    stamped_from = _israel_start(eve)
    not_reminded = or_(
        Registration.reminder_sent_at.is_(None),
        Registration.reminder_sent_at < stamped_from,
    )
    common = (
        Registration.status == "registered",
        Registration.created_at < signed_before,
        not_reminded,
    )
    queries = (
        db.query(Registration.event_id)
        .join(Event, Registration.event_id == Event.id)
        .filter(*common, Event.event_date == today, Event.is_active.is_(True)),
        db.query(Registration.experience_id)
        .join(Experience, Registration.experience_id == Experience.id)
        .filter(
            *common,
            Experience.is_active.is_(True),
            Experience.status == "approved",
            or_(
                (Experience.is_recurring.isnot(True))
                & (Experience.event_date == today),
                (Experience.is_recurring.is_(True))
                & (Registration.session_date == today),
            ),
        ),
    )
    for query in queries:
        for (item_id,) in query.all():
            out.add(item_id)
    return out


def group_buy_over_the_limit(db: Session, today: date) -> Broken:
    """An open group buy with more site joiners than its people cap, or more
    units than its unit cap. The owner's off-site counts are left out, so
    only what the site itself let in is counted."""
    out = Broken("group_buy_over_the_limit")
    rows = (
        db.query(
            GroupBuy.id,
            GroupBuy.max_participants,
            GroupBuy.max_units,
            func.count(GroupBuyCommit.id),
            func.coalesce(func.sum(GroupBuyCommit.quantity), 0),
        )
        .join(GroupBuyCommit, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(GroupBuy.deadline >= _israel_start(today))
        .group_by(GroupBuy.id, GroupBuy.max_participants, GroupBuy.max_units)
        .all()
    )
    for gb_id, max_people, max_units, people, units in rows:
        if (max_people is not None and int(people) > int(max_people)) or (
            max_units is not None and int(units) > int(max_units)
        ):
            out.add(gb_id)
    return out


PROMISES: tuple[Callable[[Session, date], Broken], ...] = (
    over_the_limit,
    free_place_not_offered,
    reminder_missing,
    group_buy_over_the_limit,
)


def check_promises(db: Session, today: date | None = None) -> list[Broken]:
    """Every promise that is broken somewhere, with its count. Reads only."""
    day = today or israel_today()
    return [found for check in PROMISES if (found := check(db, day)).count]


def report_broken(broken: list[Broken]) -> None:
    """One Sentry warning per broken promise; a log line when Sentry is off."""
    for found in broken:
        message = f"[DATA-PROMISE] {found.name}: {found.count}"
        sent = report_ops_alert(
            ALERT_KIND, found.name, message, {"item_ids": found.item_ids}
        )
        if not sent:
            logger.warning("%s items=%s", message, found.item_ids)


def run_in_read_only(db: Session, today: date | None = None) -> list[Broken]:
    """The night's check inside a READ ONLY transaction: Postgres refuses any
    write in it, whatever a check does by mistake."""
    try:
        db.execute(text("SET TRANSACTION READ ONLY"))
        return check_promises(db, today)
    finally:
        db.rollback()
