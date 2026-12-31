# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_track
Purpose:  Which track a business is on after its notice (business terms §4): what it
          may choose, the choice it made, and what happens when the notice
          runs out without one. The only writer of `business_billing.state`.
Touches:  billing_tracks, billing_notices (read, locked), business_billing,
          billing_state_changes. The caller commits.
Does NOT: send anything (services/billing_notice.py), charge, or take a card.
          Cancelling or changing a track that already runs is stage 6.
Related:  app/models/billing_accounts.py · app/pricing.py ·
          app/services/billing_statement.py · app/services/capabilities.py.
History:  MEH-3180 (stage 3, 2026-12-23; no approval, no charge, 2026-12-24).

A row in billing_tracks is an approval: the owner picked a track and ticked the
updated terms (`chosen_at`, `chosen_by_user_id`; the terms version is on the
user). Nothing else opens one, so a day with no row carries no commission
(Sapir, 24/12/2026: a business that did not answer is not charged). The shop
stays free and paid orders stop until it approves.

A choice made during the notice is one row that starts the day after it, and
changing one's mind before that day rewrites the row: a business cannot grow
the table by clicking, and only the last choice was ever agreed to.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any, cast
from uuid import UUID

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import pricing
from app.models.billing import BusinessBilling
from app.models.billing_accounts import (
    BillingNotice,
    BillingStateChange,
    BillingTrack,
)
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.services.capabilities import (
    NOTICE_CAN_STOP,
    TRACK_NOTICES,
    billing_state,
)
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

# What a business may have chosen; what it is offered now is offered_tracks().
# The database also allows «page_only» as a track:
# Sapir dropped it on 24/12/2026, before anyone was on it. Nothing writes it.
OFFERED_TRACKS = ("monthly", "yearly", "commission")
# The state of a business whose notice ended and that approved nothing.
STOPPED_STATE = "page_only"


class NoOpenNotice(Exception):
    """There is nothing to approve now: no notice runs and nothing stopped."""


class TrackNotOffered(Exception):
    """The track is not one this business can choose now."""


class PriceListChanged(Exception):
    """The choice was made on other prices than the notice named."""


def is_launch_joiner(producer: Producer) -> bool:
    """business terms §4 «early»: joined before the launch period ended (Israel date)."""
    return pricing.joined_in_launch(joined_on(producer), pricing.LAUNCH_OVER_FROM)


def joined_on(producer: Any) -> date:
    """The Israel day the business joined: the first day it had an owner. A
    page the admin prepared joins when its owner takes it, not when it was
    written. No such day = the owner opened the page herself."""
    if producer.owner_joined_on is not None:
        return cast(date, producer.owner_joined_on)
    return as_utc(producer.created_at).astimezone(ISRAEL_TZ).date()


def owner_linked(producer: Any) -> None:
    """An owner took a page the admin prepared. Called by every route that
    links one. Another owner later changes nothing: the business joined once."""
    if producer.owner_joined_on is None:
        producer.owner_joined_on = israel_today()


def owner_unlinked(producer: Any) -> None:
    """The owner is taken off the page: keep the day before the next one."""
    producer.owner_joined_on = joined_on(producer)


def joiner_notice(kind: str, producer: Producer) -> bool:
    """A launch joiner's first notice: the reduced rate, with no track to pick
    (§4 «early»). It still has to approve the terms."""
    return kind == "start" and is_launch_joiner(producer)


def offered_tracks(*, reduced: bool) -> tuple[str, ...]:
    """A launch joiner already gets the subscriber's rate with no subscription
    fee, so no other track is worth offering. Nobody is offered a subscription
    while pricing.SUBSCRIPTION_BLOCKERS lists what selling one still lacks."""
    if reduced or pricing.SUBSCRIPTION_BLOCKERS:
        return ("commission",)
    return OFFERED_TRACKS


def first_day(notice: BillingNotice) -> date:
    """The first day the track covers: the day after the notice period."""
    if notice.ends_on is None:  # set together with sent_at (ck_billing_notices_sent)
        raise ValueError("a notice that was not sent has no first day")
    return notice.ends_on + timedelta(days=1)


def open_notice(
    db: Session, producer_id: Any, *, lock: bool = False
) -> BillingNotice | None:
    """The notice under way, if one is: sent, and its last day not passed."""
    query = (
        db.query(BillingNotice)
        .filter(
            BillingNotice.producer_id == producer_id,
            BillingNotice.kind.in_(TRACK_NOTICES),
            BillingNotice.ends_on >= israel_today(),
        )
        .order_by(BillingNotice.ends_on.desc())
    )
    return (query.with_for_update() if lock else query).first()


def lists_told(db: Session, producer_id: Any) -> list[tuple[int, date]]:
    """Every price list the business was told about in writing, and the first
    day it applies to it (pricing.price_list_told)."""
    rows: Any = db.query(BillingNotice).filter(
        BillingNotice.producer_id == producer_id,
        BillingNotice.kind.in_((*TRACK_NOTICES, "price_change")),
        BillingNotice.ends_on.isnot(None),
    )
    return [(row.price_list_version, first_day(row)) for row in rows]


def every_list_told(db: Session) -> dict[UUID, list[tuple[int, date]]]:
    """lists_told() of every business, in one read."""
    rows: Any = db.query(BillingNotice).filter(
        BillingNotice.kind.in_((*TRACK_NOTICES, "price_change")),
        BillingNotice.ends_on.isnot(None),
    )
    told: dict[UUID, list[tuple[int, date]]] = {}
    for row in rows:
        pair = (row.price_list_version, first_day(row))
        told.setdefault(row.producer_id, []).append(pair)
    return told


def price_list_for(db: Session, producer_id: Any, day: date) -> pricing.PriceList:
    """The prices of one business on a day."""
    return pricing.price_list_told(lists_told(db, producer_id), day)


def running_track(db: Session, producer_id: Any) -> BillingTrack | None:
    """The one open row: the track that runs, or the one about to start."""
    return (
        db.query(BillingTrack)
        .filter(
            BillingTrack.producer_id == producer_id, BillingTrack.ends_before.is_(None)
        )
        .first()
    )


def joiner_rate_ended(db: Session, day: date) -> Any:
    """The businesses whose reduced rate was over before `day`: the notice that
    ends it has run out."""
    return db.query(BillingNotice.producer_id).filter(
        BillingNotice.kind == "joiner_end", BillingNotice.ends_on < day
    )


def at_reduced_rate(
    db: Session, producer: Producer, notice: BillingNotice | None
) -> bool:
    """Is what the owner sees priced at the launch joiner's reduced rate?
    During a notice: the tracks on offer. Otherwise: the track that runs,
    until the notice that ends the joiner's months has itself ended."""
    if notice is not None:
        return joiner_notice(str(notice.kind), producer)
    if not is_launch_joiner(producer):
        return False
    ended = joiner_rate_ended(db, israel_today())
    return ended.filter(BillingNotice.producer_id == producer.id).first() is None


def chosen_for(db: Session, notice: BillingNotice) -> str | None:
    """The track chosen for the day after this notice, or None so far."""
    row = running_track(db, notice.producer_id)
    if row is None or row.starts_on != first_day(notice):
        return None
    return str(row.track)


def approved_after(db: Session, notice: BillingNotice) -> bool:
    """Was a track approved for the days after this notice, also a late one?"""
    row: Any = running_track(db, notice.producer_id)
    return row is not None and row.starts_on >= first_day(notice)


def last_notice(
    db: Session, producer_id: Any, *, lock: bool = False
) -> BillingNotice | None:
    """The newest notice that ends in a track, also when its last day passed."""
    query = (
        db.query(BillingNotice)
        .filter(
            BillingNotice.producer_id == producer_id,
            BillingNotice.kind.in_(TRACK_NOTICES),
            BillingNotice.ends_on.isnot(None),
        )
        .order_by(BillingNotice.ends_on.desc())
    )
    return (query.with_for_update() if lock else query).first()


def stopped_since(
    db: Session, producer: Producer, *, lock: bool = False
) -> date | None:
    """The first day without paid orders, for a business whose notice ended and
    that approved nothing. None = not stopped.

    A notice ends at midnight and the daily run records it in the morning, or
    after Shabbat. In between this already says so, and she can approve."""
    notice = last_notice(db, producer.id, lock=lock)
    if notice is None or first_day(notice) > israel_today():
        return None
    state = billing_state(db, producer.id)
    waits = state in NOTICE_CAN_STOP and not approved_after(db, notice)
    return first_day(notice) if waits or state == STOPPED_STATE else None


def current_track(db: Session, producer: Producer) -> tuple[str, date] | None:
    """The track that runs, or the one approved to start, and its first day."""
    row: Any = running_track(db, producer.id)
    return (str(row.track), row.starts_on) if row is not None else None


def approved_on(db: Session, producer_id: Any, day: date) -> bool:
    """Did an approved track cover this day? Without one nothing is owed."""
    return (
        db.query(BillingTrack.id)
        .filter(
            BillingTrack.producer_id == producer_id,
            BillingTrack.starts_on <= day,
            or_(BillingTrack.ends_before.is_(None), BillingTrack.ends_before > day),
        )
        .first()
        is not None
    )


def move_state(
    db: Session, producer_id: Any, to_state: str, reason: str, version: int
) -> None:
    """Move the business to a billing state and write the history row. Moving
    to the state it is already in changes nothing."""
    was = billing_state(db, producer_id)
    if was == to_state:
        return
    row: Any = db.get(BusinessBilling, producer_id, with_for_update=True)
    if row is None:
        row = BusinessBilling(producer_id=producer_id)
        db.add(row)
    row.state = to_state
    row.state_since = utc_now()
    row.price_list_version = version
    db.add(
        BillingStateChange(
            producer_id=producer_id, from_state=was, to_state=to_state, reason=reason
        )
    )


def _close_track(db: Session, producer_id: Any, day: date) -> None:
    """End the running track before `day`, if one started earlier."""
    row: Any = running_track(db, producer_id)
    if row is not None and row.starts_on < day:
        row.ends_before = day
        db.flush()


def choose_track(
    db: Session, producer: Producer, track: str, version: int, user_id: UUID
) -> tuple[BillingTrack, bool]:
    """Record the owner's approval of a track. (row, whether it changed
    anything). During a notice it starts the day after it, and choosing again
    before that day rewrites the row. After one that ended without an approval
    it starts today, and paid orders open again."""
    notice = open_notice(db, producer.id, lock=True)
    if notice is not None:
        starts, prices_version = first_day(notice), int(notice.price_list_version)
    elif (stopped := stopped_since(db, producer, lock=True)) is not None:
        # The days between are nobody's: an earlier track ends where they start.
        _close_track(db, producer.id, stopped)
        starts = israel_today()
        prices_version = price_list_for(db, producer.id, starts).version
    else:
        raise NoOpenNotice
    reduced = at_reduced_rate(db, producer, notice)
    if track not in offered_tracks(reduced=reduced):
        raise TrackNotOffered
    if version != prices_version:
        raise PriceListChanged
    row: Any = running_track(db, producer.id)
    if row is not None and row.starts_on < starts:
        _close_track(db, producer.id, starts)
        row = None
    if row is not None and row.track == track:
        return row, False
    if row is None:
        row = BillingTrack(producer_id=producer.id, starts_on=starts)
        db.add(row)
    row.track = track
    row.price_list_version = prices_version
    row.chosen_by = "owner"
    row.chosen_by_user_id = user_id
    row.chosen_at = utc_now()
    db.flush()
    if notice is None and billing_state(db, producer.id) != "unpaid":
        move_state(db, producer.id, "active", "approved_late", prices_version)
    return row, True


def end_notice(db: Session, notice: BillingNotice, producer: Producer) -> bool:
    """The notice ran out. Was a track approved? If not, nothing is charged
    from its first day on, and paid orders stop until one is.

    She may have approved since the caller read its list: the notice is locked
    as choose_track() locks it, and the track is read after that."""
    last_notice(db, producer.id, lock=True)
    approved = approved_after(db, notice)
    if not approved:
        _close_track(db, producer.id, first_day(notice))
    # A business that owes stays `unpaid`, which is closed too.
    if billing_state(db, producer.id) in ("notice", "active"):
        to_state = "active" if approved else STOPPED_STATE
        reason = "track_chosen" if approved else "notice_ended"
        move_state(db, producer.id, to_state, reason, notice.price_list_version)
    return approved
