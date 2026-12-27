"""
Module:   test_meh4467_one_row_does_not_stop_the_rest
Purpose:  A daily job that closes or reminds many rows and commits once: one
          row that raises is skipped and reported, the others are done, and
          nobody gets an email about the row that was undone.
Touches:  The test database (group buys, their participants).
Related:  backend/app/utils/one_row.py · tests/test_meh3287_group_buy_expiry.py
          (what the jobs do when nothing fails).
History:  Refs MEH-4467 (creation, 27/12/2026).
"""

from __future__ import annotations

from datetime import timedelta

import pytest

import app.services.group_buy_expiry as expiry
import app.services.group_buy_pickup_reminder as pickup
import app.utils.one_row as one_row_module
from app.models.models import GroupBuy, GroupBuyCommit
from app.utils.clock import utc_now
from tests.conftest import make_producer, make_user

NOW = utc_now()


@pytest.fixture
def reported(monkeypatch):
    seen = []
    monkeypatch.setattr(
        one_row_module,
        "capture_background_exception",
        lambda exc, task: seen.append(task),
    )
    return seen


def _two_groups(db, **fields):
    """The older one («תקול») comes first; each has one participant."""
    producer = make_producer(db)
    out = []
    for name in ("תקול", "תקין"):
        gb = GroupBuy(
            producer_id=producer.id,
            title=name,
            product_name=name,
            price_per_unit_regular=120,
            price_per_unit_group=90,
            min_participants=5,
            deadline=NOW - timedelta(hours=1),
            **fields,
        )
        db.add(gb)
        db.flush()
        user = make_user(db, email=f"p{len(out)}-one-row@example.com")
        db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=1))
        db.commit()
        out.append(gb.id)
    return out


def _breaks_on_the_first(real):
    def call(*args, **kwargs):
        gb = next(a for a in args if isinstance(a, GroupBuy))
        if gb.title == "תקול":
            raise ValueError("a row nobody expected")
        return real(*args, **kwargs)

    return call


def _get(db, gb_id):
    db.expire_all()
    return db.get(GroupBuy, gb_id)


def test_a_group_that_cannot_be_closed_does_not_hold_back_the_rest(
    db, monkeypatch, reported
):
    broken, fine = _two_groups(db, status="open")
    mailed = []
    monkeypatch.setattr(
        expiry, "member_emails", _breaks_on_the_first(expiry.member_emails)
    )
    monkeypatch.setattr(
        expiry,
        "notify_participant_expired",
        lambda email, title, *a, **k: mailed.append(title),
    )
    assert expiry.expire_unfunded_group_buys(db, now=NOW) == 1
    assert _get(db, fine).status == "cancelled"
    assert _get(db, broken).status == "open"  # tried again on the next run
    assert mailed == ["תקין"]
    assert reported == ["group_buy_expiry"]


def test_a_final_price_that_cannot_be_set_does_not_hold_back_the_rest(
    db, monkeypatch, reported
):
    broken, fine = _two_groups(
        db, status="funded", price_tiers=[{"min_units": 1, "price": 80}]
    )
    mailed = []
    monkeypatch.setattr(
        expiry,
        "participant_unit_price",
        _breaks_on_the_first(expiry.participant_unit_price),
    )
    monkeypatch.setattr(
        expiry,
        "notify_participant_final_price",
        lambda email, title, *a, **k: mailed.append(title),
    )
    assert expiry.freeze_tier_prices(db, now=NOW) == 1
    assert _get(db, fine).final_price_per_unit is not None
    # Undone with its row: a price without its email would never be sent.
    assert _get(db, broken).final_price_per_unit is None
    assert mailed == ["תקין"]
    assert reported == ["group_buy_final_price"]


def test_a_reminder_that_cannot_be_written_does_not_hold_back_the_rest(
    db, monkeypatch, reported
):
    broken, fine = _two_groups(
        db,
        status="funded",
        pickup_starts_at=NOW + timedelta(minutes=5),
        pickup_ends_at=NOW + timedelta(hours=1),
    )
    mailed = []
    monkeypatch.setattr(pickup, "pickup_text", _breaks_on_the_first(pickup.pickup_text))
    monkeypatch.setattr(
        pickup,
        "notify_pickup_reminder",
        lambda email, title, *a, **k: mailed.append(title),
    )
    assert pickup.send_pickup_reminders(db, now=NOW) == 1
    assert _get(db, fine).pickup_reminder_sent_at is not None
    assert _get(db, broken).pickup_reminder_sent_at is None
    assert mailed == ["תקין"]
    assert reported == ["group_buy_pickup_reminder"]
