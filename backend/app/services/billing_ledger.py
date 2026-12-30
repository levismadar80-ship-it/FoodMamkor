"""
Module:   billing_ledger
Purpose:  Write the billable-events ledger: one row when a business gets a
          booking through the site, and a void when that booking is cancelled
          in time. Nothing is charged — the ledger only counts (ADR-042).
Touches:  billable_events (insert / status update), inside the caller's
          transaction, behind a SAVEPOINT.
Does NOT: commit, send anything, or ever fail the caller: a ledger error is
          rolled back to the savepoint and reported to Sentry, and the sign-up
          / handover / status change goes through. Does NOT read personal data.
          Monthly totals and the threshold are MEH-3181, not here.
Related:  app/models/billing.py · app/pricing.py ·
          routers/registrations.py (sign-up, cancel) ·
          routers/group_buys.py (fulfilled) · routers/rescue.py (handed) ·
          services/billing_report.py (a reported booking) ·
          services/product_order_actions.py (product order handed, MEH-4320) ·
          services/billing_unmarked_orders.py (an order never marked).
History:  MEH-3179 (creation, 2026-11-14).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, cast
from uuid import UUID

from sqlalchemy import Date, and_, exists, func, literal, or_
from sqlalchemy import cast as cast_sql
from sqlalchemy.orm import Session

from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.pricing import (
    AGOROT_PER_SHEKEL,
    PriceList,
    billing_is_on,
    booking_fee_agorot,
    rescue_bag_fee_agorot,
)
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services import billing_track
from app.services.date_rules import has_started
from app.services.group_buy_pricing import (
    committed_units,
    freeze_final_price,
    participant_unit_price,
)
from app.models.models import Event, Registration
from app.utils.clock import ISRAEL_TZ, israel_today

logger = logging.getLogger(__name__)


def _now() -> datetime:
    """Aware UTC — the ledger's columns are timestamptz (utc_now() is naive)."""
    return datetime.now(timezone.utc)


def shekels_to_agorot(amount: Any) -> int:
    """A shekel price (int, Decimal or None) as whole agorot; None / <=0 → 0."""
    if amount is None:
        return 0
    agorot = (Decimal(str(amount)) * AGOROT_PER_SHEKEL).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    return max(int(agorot), 0)


@dataclass(frozen=True)
class _Booking:
    producer_id: UUID | None
    kind: str
    source_id: UUID
    quantity: int
    base_amount_agorot: int
    # When the customer sent it. None = just now (a sign-up).
    placed_at: datetime | None = None
    # The day of the event or workshop. None = not an item with a day.
    item_date: date | None = None
    # The sign-up itself, to see that its guest is not counted already.
    signup: Any = None

    def fee(self, prices: PriceList) -> int:
        if self.kind == "rescue_bag":
            return rescue_bag_fee_agorot(self.quantity, prices)
        return booking_fee_agorot(self.base_amount_agorot, prices)


def _counted_at(db: Session, booking: _Booking) -> datetime:
    """The moment the booking counts from: now. A booking the customer sent on
    a day with no approved track is written to that day instead, so it stays
    outside every charged day and every monthly sum (business terms §4, «nochoice»).
    A track can start before the phase moves, so while billing is off only a
    business with no approved track today is left alone."""
    now = _now()
    if booking.placed_at is None:
        return now
    if not billing_is_on() and not billing_track.approved_on(
        db, booking.producer_id, israel_today()
    ):
        return now
    placed: Any = as_utc(booking.placed_at)
    day = placed.astimezone(ISRAEL_TZ).date()
    return now if billing_track.approved_on(db, booking.producer_id, day) else placed


def _record(db: Session, booking: _Booking) -> None:
    """Insert one ledger row unless (kind, source_id) is already there.

    Runs behind a SAVEPOINT in the caller's transaction, so the row commits
    or rolls back together with the booking, and a failure here never breaks
    the booking itself.
    """
    if booking.producer_id is None:
        return  # an experience hosted by a user with no business: not billable
    # The caller's own pending changes are flushed OUT here, so an error in
    # them surfaces as the caller's error and is never mistaken for (and
    # swallowed as) a ledger failure.
    db.flush()
    try:
        with db.begin_nested():
            exists = (
                db.query(BillableEvent.id)
                .filter(
                    BillableEvent.kind == booking.kind,
                    BillableEvent.source_id == booking.source_id,
                )
                .first()
            )
            if exists and booking.kind == "product_order":
                _count_again(db, booking)
            if exists or _counted_for_that_day(db, booking):
                return
            # The list this business was told about, not simply today's (§4).
            prices = billing_track.price_list_for(
                db, booking.producer_id, israel_today()
            )
            db.add(
                BillableEvent(
                    producer_id=booking.producer_id,
                    producer_ref=booking.producer_id,
                    kind=booking.kind,
                    source_id=booking.source_id,
                    occurred_at=_counted_at(db, booking),
                    created_at=_now(),
                    quantity=max(booking.quantity, 1),
                    base_amount_agorot=booking.base_amount_agorot,
                    fee_agorot=booking.fee(prices),
                    price_list_version=prices.version,
                    item_date=booking.item_date,
                    status="counted",
                )
            )
            db.flush()
    except Exception as exc:  # noqa: BLE001 — the ledger must never break a booking
        logger.exception(
            "billing ledger: could not record %s %s", booking.kind, booking.source_id
        )
        capture_background_exception(exc, task="billing_ledger.record")


def _counted_for_that_day(db: Session, booking: _Booking) -> bool:
    """Is there a counted booking of the same person for the same day and hour of
    this item? Whoever cancels after it began stays counted, and signing up
    again for it is not a second booking: the row passes to the new sign-up, so
    it follows what becomes of that one."""
    signup, day = booking.signup, booking.item_date
    if signup is None or day is None:
        return False
    item_id = signup.event_id or signup.experience_id
    row: Any = (
        db.query(BillableEvent)
        .join(Registration, Registration.id == BillableEvent.source_id)
        .filter(
            BillableEvent.kind == booking.kind,
            BillableEvent.status == "counted",
            BillableEvent.item_date == day,
            _item_column(booking.kind) == item_id,
            func.lower(Registration.email) == func.lower(signup.email),
            Registration.session_time.is_not_distinct_from(signup.session_time),
        )
        .first()
    )
    if row is None:
        return False
    row.source_id = booking.source_id
    db.flush()
    return True


def _report_stands(db: Session, event_id: Any) -> bool:
    """The business reported this row, and the admin accepted or did not answer
    yet. A report that was turned down holds nothing back."""
    return (
        db.query(BillingAdjustment.id)
        .filter(
            BillingAdjustment.billable_event_id == event_id,
            # Before the bill it is a report, after it a written objection.
            BillingAdjustment.kind.in_(("dispute", "objection")),
            BillingAdjustment.status.in_(("open", "accepted")),
        )
        .first()
        is not None
    )


def _count_again(db: Session, booking: _Booking) -> None:
    """An order whose row was taken back (a no-show marked by mistake) and that
    was handed after all. A row the admin removed on a report stays removed."""
    row: Any = (
        db.query(BillableEvent)
        .filter(
            BillableEvent.kind == booking.kind,
            BillableEvent.source_id == booking.source_id,
            BillableEvent.status == "voided",
        )
        .first()
    )
    if row is None or _report_stands(db, row.id):
        return
    prices = billing_track.price_list_for(db, booking.producer_id, israel_today())
    row.status, row.voided_at = "counted", None
    row.occurred_at = _counted_at(db, booking)
    row.base_amount_agorot = booking.base_amount_agorot
    row.fee_agorot = booking.fee(prices)
    row.price_list_version = prices.version
    db.flush()


def is_settled(db: Session, kind: str, source_id: Any) -> bool:
    """Counted already, or taken off after a report: nothing left to count."""
    row: Any = (
        db.query(BillableEvent)
        .filter(BillableEvent.kind == kind, BillableEvent.source_id == source_id)
        .first()
    )
    return row is not None and (row.status == "counted" or _report_stands(db, row.id))


# A month's summary that can still change; past these it is charged or closed.
OPEN_STATEMENTS = ("draft", "sent")


def _signup_date(registration: Any, item: Any) -> date | None:
    """The day a sign-up is for. None for a workshop that repeats and whose
    first day has passed: no single day is written on it."""
    if registration.session_date is not None:
        return cast(date, registration.session_date)
    if item.event_date is None or has_started(item.event_date, item.event_time):
        return None
    return cast(date, item.event_date)


def kind_of(item: Any) -> str:
    return (
        "event_registration" if isinstance(item, Event) else "experience_registration"
    )


def occasion_started(registration: Any, item: Any) -> bool:
    """Did the day and hour this sign-up is for come already?"""
    if registration.session_date is not None:
        return has_started(registration.session_date, registration.session_time)
    return item.event_date is not None and has_started(item.event_date, item.event_time)


def _took_place(day_now: Any, *, started: bool = False) -> Any:
    """SQL: this sign-up's day has come and gone, so no later cancel or delete
    takes it off (MEH-3180). `item_date` follows the item while it is moved
    ahead of time (item_moved), so a day behind the item's own means that the
    item was given a new date after it took place. `day_now` = the item's day,
    `started` = its hour came too, so a sign-up for today is not called off.

    A sign-up to a workshop that repeats, made after its first day, has no day
    written anywhere. It can be called off until the business's month is closed:
    till then the business has the summary and its days to report. After that it
    stays, as an order nobody marked does (take_back)."""
    today = israel_today()
    held = BillableEvent.held_at.isnot(None)
    month = func.date_trunc(
        "month", func.timezone(ISRAEL_TZ.key, BillableEvent.occurred_at)
    )
    closed = exists().where(
        BillingStatement.producer_id == BillableEvent.producer_id,
        BillingStatement.month == cast_sql(month, Date),
        BillingStatement.status.notin_(OPEN_STATEMENTS),
    )
    return or_(
        held,
        BillableEvent.item_date < today,
        and_(BillableEvent.item_date == today, literal(started or day_now != today)),
        and_(BillableEvent.item_date.is_(None), closed),
    )


def item_moved(db: Session, item: Any, *, kind: str, was: date) -> None:
    """The business moved an event or workshop that is still ahead (or on, see
    item_edited) from the day `was`: its sign-ups are for the new day, also when
    its hour was corrected before (item_held). Whoever cancelled while it was on
    is not coming to the new day, so that row comes off. Those of an earlier day
    took place on it and keep it."""
    db.flush()  # see _record: the caller's errors stay the caller's
    try:
        with db.begin_nested():
            signups = db.query(Registration.id).filter(
                _item_column(kind) == item.id, Registration.session_date.is_(None)
            )
            rows = db.query(BillableEvent).filter(
                BillableEvent.kind == kind,
                BillableEvent.item_date == was,
            )
            rows.filter(
                BillableEvent.status == "counted",
                BillableEvent.source_id.in_(
                    signups.filter(Registration.status == "cancelled")
                ),
            ).update(
                {"status": "voided", "voided_at": _now()}, synchronize_session=False
            )
            rows.filter(BillableEvent.source_id.in_(signups)).update(
                {"item_date": item.event_date, "held_at": None},
                synchronize_session=False,
            )
    except Exception as exc:  # noqa: BLE001 — the ledger must never break an edit
        logger.exception("billing ledger: could not move %s %s", kind, item.id)
        capture_background_exception(exc, task="billing_ledger.item_moved")


def item_held(db: Session, item: Any, *, kind: str) -> None:
    """The business changed the day or the hour of an item that had started:
    whoever signed up for it already had it, and the new time can not turn it
    back into one that is still ahead. Sign-ups with a day of their own are
    read by that day, and a workshop that repeats has none written."""
    db.flush()  # see _record
    try:
        with db.begin_nested():
            signups = db.query(Registration.id).filter(
                _item_column(kind) == item.id, Registration.session_date.is_(None)
            )
            db.query(BillableEvent).filter(
                BillableEvent.kind == kind,
                BillableEvent.source_id.in_(signups),
                BillableEvent.item_date <= israel_today(),
                BillableEvent.held_at.is_(None),
            ).update({"held_at": _now()}, synchronize_session=False)
    except Exception as exc:  # noqa: BLE001 — the ledger must never break an edit
        logger.exception("billing ledger: could not hold %s %s", kind, item.id)
        capture_background_exception(exc, task="billing_ledger.item_held")


def item_edited(
    db: Session, item: Any, old_date: Any, old_time: Any, under_way: bool
) -> None:
    """What a new day or hour means for the bookings already counted. One rule
    with the emails: an event moved to another day while it is on is still ahead
    for its guests, who are told of the new day, so its bookings move with it."""
    if not old_date:
        return
    kind = kind_of(item)
    another_day = item.event_date != old_date
    started = has_started(old_date, old_time)
    if another_day and (under_way or not started):
        item_moved(db, item, kind=kind, was=old_date)
    elif started and (another_day or item.event_time != old_time):
        item_held(db, item, kind=kind)


def _item_column(kind: str) -> Any:
    return (
        Registration.event_id
        if kind == "event_registration"
        else Registration.experience_id
    )


def record_event_registration(db: Session, registration: Any, event: Any) -> None:
    base = shekels_to_agorot(event.price)
    _record(
        db,
        _Booking(
            producer_id=event.producer_id,
            kind="event_registration",
            source_id=registration.id,
            quantity=1,
            base_amount_agorot=base,
            item_date=_signup_date(registration, event),
            signup=registration,
        ),
    )


def record_experience_registration(
    db: Session, registration: Any, experience: Any, producer_id: Any
) -> None:
    base = shekels_to_agorot(experience.price_per_person)
    _record(
        db,
        _Booking(
            producer_id=producer_id,
            kind="experience_registration",
            source_id=registration.id,
            quantity=1,
            base_amount_agorot=base,
            item_date=_signup_date(registration, experience),
            signup=registration,
        ),
    )


def record_group_buy_fulfilled(db: Session, group_buy: Any, commits: Any) -> None:
    """One row per participant's order, when the business marks the group fulfilled,
    or never marked it although it was reminded (billing_unmarked_orders.py). An
    order whose customer did not come (`no_show_at`) is not counted."""
    # slk item 2: the frozen price, else tiers; no tiers = price_per_unit_group.
    units = committed_units(commits)
    # MEH-4416 review: a business may mark a tiered group fulfilled before the
    # daily job froze its price. Freeze it here, so the ledger, the refunds and
    # the page all read the same price from now on (a no-op when frozen or
    # without tiers).
    freeze_final_price(group_buy, units)
    for commit in commits:
        if commit.no_show_at is not None:
            continue
        # MEH-4439: each order at its own price (big-buyer price when reached).
        unit = shekels_to_agorot(
            participant_unit_price(group_buy, units, int(commit.quantity or 1))
        )
        base = unit * max(commit.quantity or 1, 1)
        _record(
            db,
            _Booking(
                producer_id=group_buy.producer_id,
                kind="group_buy_order",
                source_id=commit.id,
                quantity=max(commit.quantity or 1, 1),
                base_amount_agorot=base,
                placed_at=commit.created_at,
            ),
        )


def record_product_order_handed(db: Session, order: Any) -> None:
    """Count a product order the business marked handed (MEH-4320), or never
    marked although it was reminded (services/billing_unmarked_orders.py).

    The fee is on the goods: the total the business confirmed, or the
    buyer's estimate when it never set one. The delivery fee is not part of
    it. A no-show, a cancel or a decline never reaches here. An order the
    business entered itself (`source == "owner"`: taken by phone, WhatsApp
    or at the stall) did not come through the site and is not counted.
    """
    if order.source == "owner":
        return
    final = order.final_total_agorot
    base = max(int(final if final is not None else order.estimated_total_agorot), 0)
    _record(
        db,
        _Booking(
            producer_id=order.producer_id,
            kind="product_order",
            source_id=order.id,
            quantity=1,
            base_amount_agorot=base,
            placed_at=order.created_at,
        ),
    )


def record_bag(db: Session, order: Any) -> None:
    """Count a reserved bag that was handed, or never marked although the
    business was reminded (services/billing_unmarked_orders.py)."""
    offer = order.offer
    location = offer.location if offer is not None else None
    qty = max(order.qty or 1, 1)
    _record(
        db,
        _Booking(
            producer_id=location.producer_id if location is not None else None,
            kind="rescue_bag",
            source_id=order.id,
            quantity=qty,
            base_amount_agorot=max((offer.price_agorot if offer else 0) or 0, 0) * qty,
            placed_at=order.created_at,
        ),
    )


def count_bag_and_commit(db: Session, order: Any) -> None:
    """Count a rescue order that was just marked handed, then commit.

    The commit lives here only because routers/rescue.py sits at the 1,500-line
    file cap (exec §16) and has room for one line, not two.
    """
    record_bag(db, order)
    db.commit()


def void(
    db: Session,
    *,
    kind: str,
    source_id: Any,
    item_date: date | None,
    started: bool = False,
) -> None:
    """Mark a counted sign-up voided (cancelled before it took place).
    `item_date` = the day it is for now, `started` = that hour came already;
    see _took_place."""
    db.flush()  # see _record: the caller's errors stay the caller's
    try:
        with db.begin_nested():
            db.query(BillableEvent).filter(
                BillableEvent.kind == kind,
                BillableEvent.source_id == source_id,
                BillableEvent.status == "counted",
                func.coalesce(~_took_place(item_date, started=started), True),
            ).update(
                {"status": "voided", "voided_at": _now()},
                synchronize_session=False,
            )
            db.flush()
    except Exception as exc:  # noqa: BLE001 — the ledger must never break a cancel
        logger.exception("billing ledger: could not void %s %s", kind, source_id)
        capture_background_exception(exc, task="billing_ledger.void")


def _month_is_closed(db: Session, event: Any) -> bool:
    """Its summary can no longer change. Locked, so the daily close and a late
    mark cannot each decide without the other."""
    day = as_utc(event.occurred_at).astimezone(ISRAEL_TZ).date()
    statement: Any = (
        db.query(BillingStatement)
        .filter(
            BillingStatement.producer_id == event.producer_id,
            BillingStatement.month == day.replace(day=1),
        )
        .populate_existing()
        .with_for_update()
        .first()
    )
    return statement is not None and statement.status not in OPEN_STATEMENTS


def take_back(db: Session, kind: str, source_id: Any) -> None:
    """A booking counted while it was unmarked did not take place after all.

    After its month closed the row stays counted: the charge stands, and a row
    taken back then could be counted, and charged, once more in a later month.
    """
    db.flush()  # see _record: the caller's errors stay the caller's
    try:
        with db.begin_nested():
            event: Any = (
                db.query(BillableEvent)
                .filter(
                    BillableEvent.kind == kind,
                    BillableEvent.source_id == source_id,
                    BillableEvent.status == "counted",
                )
                .first()
            )
            if event is not None and not _month_is_closed(db, event):
                event.status, event.voided_at = "voided", _now()
                db.flush()
    except Exception as exc:  # noqa: BLE001 — the ledger must never break a cancel
        logger.exception("billing ledger: could not take back %s %s", kind, source_id)
        capture_background_exception(exc, task="billing_ledger.take_back")


def take_back_group_buy(db: Session, commits: Any) -> None:
    """A group counted while it was unmarked was cancelled after all."""
    for commit in sorted(commits, key=lambda c: str(c.id)):
        take_back(db, "group_buy_order", commit.id)


def void_reported(db: Session, event: Any) -> None:
    """Void a row the business reported as not having taken place, after the
    admin agreed (MEH-3180). Unlike the writers above it raises: the charge is
    computed from it in the same transaction."""
    if event.status == "counted":
        event.status = "voided"
        event.voided_at = _now()
    db.flush()


def void_item_registrations(db: Session, item: Any, *, kind: str) -> None:
    """Void the rows of an UPCOMING event / experience that is being deleted.

    Its sign-ups never take place, so they are not bookings the business got.
    An item that started keeps its rows, also later the same day (MEH-4467):
    those sign-ups happened. MEH-3441: a sign-up
    for a listed date goes by that date instead. Call BEFORE the
    delete — the registrations cascade away with the item.
    """
    upcoming = item.event_date is not None and not has_started(
        item.event_date, item.event_time
    )
    db.flush()
    try:
        with db.begin_nested():
            ids = {
                row_id: day
                for (row_id, day, at) in db.query(
                    Registration.id,
                    Registration.session_date,
                    Registration.session_time,
                ).filter(_item_column(kind) == item.id)
                # MEH-3441: a sign-up for a listed date is upcoming by its
                # own date, whatever the workshop's first date says.
                if (not has_started(day, at) if day is not None else upcoming)
            }
            dated = [row_id for row_id, day in ids.items() if day is not None]
            if not ids:
                return
            db.query(BillableEvent).filter(
                BillableEvent.kind == kind,
                BillableEvent.source_id.in_(ids),
                BillableEvent.status == "counted",
                or_(
                    # Held (item_held) = it took place before the day was given.
                    and_(
                        BillableEvent.source_id.in_(dated),
                        BillableEvent.held_at.is_(None),
                    ),
                    func.coalesce(~_took_place(item.event_date), True),
                ),
            ).update(
                {"status": "voided", "voided_at": _now()},
                synchronize_session=False,
            )
    except Exception as exc:  # noqa: BLE001 — the ledger must never break a delete
        logger.exception("billing ledger: could not void rows of %s %s", kind, item.id)
        capture_background_exception(exc, task="billing_ledger.void_item")
