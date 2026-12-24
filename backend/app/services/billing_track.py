# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_track
Purpose:  Which track a business is on after its notice (terms §11): what it
          may choose, the choice it made, and what happens when the notice
          runs out. The only writer of `business_billing.state`.
Touches:  billing_tracks, billing_notices (read, locked), business_billing,
          billing_state_changes. The caller commits.
Does NOT: send anything (services/billing_notice.py), charge, or take a card.
          Cancelling or changing a track that already runs is stage 6.
Related:  app/models/billing_accounts.py · app/pricing.py ·
          app/services/billing_statement.py · app/services/capabilities.py.
History:  MEH-3180 (stage 3, 2026-12-23).

A choice made during the notice is one row that starts the day after it, and
changing one's mind before that day rewrites the row: a business cannot grow
the table by clicking, and only the last choice was ever agreed to.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from uuid import UUID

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
from app.services.capabilities import LAUNCH_STATE, billing_state
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

# The notices that end in a track.
TRACK_NOTICES = ("start", "joiner_end")
# What a business may choose. The database also allows «page_only»: Sapir
# dropped it on 24/12/2026, before anyone was on it, because it cost the same
# as no subscription and allowed less. Nothing writes it.
OFFERED_TRACKS = ("monthly", "yearly", "commission")
# The track of a business that chose nothing (§11 «nochoice», «early»).
DEFAULT_TRACK = "commission"


class NoOpenNotice(Exception):
    """There is no notice, or its last day has passed."""


class TrackNotOffered(Exception):
    """The track is not one this business can choose now."""


class PriceListChanged(Exception):
    """The choice was made on other prices than the notice named."""


def is_launch_joiner(producer: Producer) -> bool:
    """§11 «early»: joined before the launch period ended (Israel date)."""
    if pricing.LAUNCH_OVER_FROM is None:
        return True
    created: Any = producer.created_at
    return as_utc(created).astimezone(ISRAEL_TZ).date() < pricing.LAUNCH_OVER_FROM


def must_choose(kind: str, producer: Producer) -> bool:
    """A launch joiner's first notice asks for nothing: it goes on at the
    reduced rate by itself. After every other notice a business that did not
    answer goes on without a subscription (§11 «nochoice»)."""
    return kind != "start" or not is_launch_joiner(producer)


def offered_tracks(kind: str, producer: Producer) -> tuple[str, ...]:
    """Nothing for a launch joiner: it already pays the subscriber's rate and
    no subscription fee (§11 «early»), so no other track is worth offering."""
    return OFFERED_TRACKS if must_choose(kind, producer) else ()


def first_day(notice: BillingNotice) -> date:
    """The first day the track covers: the day after the notice period."""
    ends_on: Any = notice.ends_on
    return ends_on + timedelta(days=1)  # type: ignore[no-any-return]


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


def at_reduced_rate(
    db: Session, producer: Producer, notice: BillingNotice | None
) -> bool:
    """Is what the owner sees priced at the launch joiner's reduced rate?
    During a notice: the tracks on offer. Otherwise: the track that runs,
    until the notice that ends the joiner's months has itself ended."""
    if notice is not None:
        return not must_choose(str(notice.kind), producer)
    if not is_launch_joiner(producer):
        return False
    ended = db.query(BillingNotice.id).filter(
        BillingNotice.producer_id == producer.id,
        BillingNotice.kind == "joiner_end",
        BillingNotice.ends_on < israel_today(),
    )
    return ended.first() is None


def chosen_for(db: Session, notice: BillingNotice) -> str | None:
    """The track chosen for the day after this notice, or None so far."""
    row = running_track(db, notice.producer_id)
    if row is None or row.starts_on != first_day(notice):
        return None
    return str(row.track)


def last_notice(db: Session, producer_id: Any) -> BillingNotice | None:
    """The newest notice that ends in a track, also when its last day passed."""
    return (
        db.query(BillingNotice)
        .filter(
            BillingNotice.producer_id == producer_id,
            BillingNotice.kind.in_(TRACK_NOTICES),
            BillingNotice.ends_on.isnot(None),
        )
        .order_by(BillingNotice.ends_on.desc())
        .first()
    )


def current_track(db: Session, producer: Producer) -> tuple[str, date] | None:
    """The track that runs, or the one chosen to start, and its first day.

    A notice ends at midnight and the daily run records it in the morning, or
    after Shabbat. In between a business that chose nothing is already on the
    track §11 gives it, so this says so and never «everything is free»."""
    row: Any = running_track(db, producer.id)
    notice = last_notice(db, producer.id)
    waits = (
        notice is not None
        and first_day(notice) <= israel_today()
        and billing_state(db, producer.id) == "notice"
    )
    if waits and notice is not None and chosen_for(db, notice) is None:
        return DEFAULT_TRACK, first_day(notice)
    return (str(row.track), row.starts_on) if row is not None else None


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


def _open_track(  # noqa: PLR0913 — the columns of one consent
    db: Session,
    notice: BillingNotice,
    track: str,
    *,
    chosen_by: str,
    user_id: UUID | None = None,
) -> BillingTrack:
    """Write the track that starts after `notice`. An earlier track is closed
    on that day; a choice that has not started yet is rewritten."""
    starts: date = first_day(notice)
    row: Any = running_track(db, notice.producer_id)
    if row is not None and row.starts_on < starts:
        row.ends_before = starts
        db.flush()
        row = None
    if row is None:
        row = BillingTrack(producer_id=notice.producer_id, starts_on=starts)
        db.add(row)
    row.track = track
    row.price_list_version = notice.price_list_version
    row.chosen_by = chosen_by
    row.chosen_by_user_id = user_id
    row.chosen_at = utc_now()
    db.flush()
    return row  # type: ignore[no-any-return]


def choose_track(
    db: Session, producer: Producer, track: str, version: int, user_id: UUID
) -> tuple[BillingTrack, bool]:
    """Record the owner's choice. (row, whether it changed anything)."""
    notice = open_notice(db, producer.id, lock=True)
    if notice is None:
        raise NoOpenNotice
    if track not in offered_tracks(str(notice.kind), producer):
        raise TrackNotOffered
    if version != notice.price_list_version:
        raise PriceListChanged
    now = running_track(db, producer.id)
    if now is not None and now.track == track and now.starts_on == first_day(notice):
        return now, False
    return _open_track(db, notice, track, chosen_by="owner", user_id=user_id), True


def end_notice(db: Session, notice: BillingNotice, producer: Producer) -> str | None:
    """The notice ran out: apply what was chosen, or what §11 says when
    nothing was. Returns the track nobody chose, or None when one was chosen."""
    row = running_track(db, producer.id)
    chosen = row is not None and row.starts_on == first_day(notice)
    by_default: str | None = None
    if not chosen:
        by_default = DEFAULT_TRACK
        _open_track(db, notice, by_default, chosen_by="notice_ended")
    # `joiner_end` runs while the business is charged as usual, or owes.
    if billing_state(db, producer.id) != "notice":
        return by_default
    version: Any = notice.price_list_version
    reason = "track_chosen" if chosen else "notice_ended"
    move_state(db, producer.id, "active", reason, version)
    return by_default


__all__ = [
    "LAUNCH_STATE",
    "NoOpenNotice",
    "PriceListChanged",
    "TrackNotOffered",
    "choose_track",
    "current_track",
    "end_notice",
    "first_day",
    "is_launch_joiner",
    "every_list_told",
    "lists_told",
    "move_state",
    "must_choose",
    "offered_tracks",
    "open_notice",
    "price_list_for",
    "running_track",
]
