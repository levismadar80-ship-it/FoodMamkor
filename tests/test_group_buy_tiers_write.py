"""MEH-4416 stage B (slk item 2): price tiers on create, the price read on the
group page, the payment gate, and the daily freeze + final-price email.

Plan + Fable review: /mnt/project-files/slk-features/group-buy-tiers-plan.md.
"""

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest

import app.services.group_buy_expiry as expiry
from app.models.billing import BillableEvent
from app.schemas.group_buys_requests import (
    TIERS_FIRST_ABOVE_MIN,
    TIERS_OVER_MAX_UNITS,
    TIERS_PRICE_ORDER,
    TIERS_TOO_MANY,
    TIERS_UNITS_ORDER,
)
from app.services import mcp_activities
from app.services.prepay_refunds import _gb_could_be_paid
import app.services.group_buy_notifications as notifications
from app.models.models import GroupBuy, GroupBuyCommit
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

NOW = utc_now()
TIERS = [{"min_units": 10, "price": 80}, {"min_units": 30, "price": 70}]


@pytest.fixture
def mails(monkeypatch):
    sent = []
    monkeypatch.setattr(
        notifications,
        "_send_email",
        lambda to, subject, body, test_cause=False, kind=None, about=None: sent.append(
            (to, subject, body)
        ),
    )
    return sent


def _owner(db):
    producer = make_producer(db, name="משק הזיתים", status="approved")
    user = make_user(db, role="producer", email=f"t-{uuid4().hex[:6]}@test.com")
    user.producer_id = producer.id
    db.commit()
    db.refresh(user)
    return producer, user


def _payload(**overrides):
    payload = {
        "title": "רכש שמן זית",
        "product_name": "שמן זית כתית",
        "unit": "ליטר",
        "price_per_unit_regular": 100,
        "price_per_unit_group": 90,
        "min_participants": 3,
        "deadline": (utc_now() + timedelta(days=10)).isoformat(),
        "fulfillment_note": "איסוף מהמשק ביום שישי",
    }
    payload.update(overrides)
    return payload


def _group(db, producer, *, status="funded", tiers=TIERS, delta=timedelta(hours=-1)):
    gb = GroupBuy(
        producer_id=producer.id,
        title="רכש שמן",
        product_name="שמן",
        price_per_unit_regular=100,
        price_per_unit_group=90,
        min_participants=2,
        deadline=NOW + delta,
        status=status,
        price_tiers=[
            {"min_units": t["min_units"], "price": str(t["price"])} for t in tiers
        ]
        if tiers
        else None,
    )
    db.add(gb)
    db.commit()
    db.refresh(gb)
    return gb


def _join(db, gb, quantity, email=None):
    user = make_user(db, email=email or f"j-{uuid4().hex[:6]}@example.com")
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=quantity))
    db.commit()
    return user


# --- create -----------------------------------------------------------------


def test_create_stores_tiers_and_the_page_reads_them(client, db):
    _, user = _owner(db)
    r = client.post(
        "/group-buys", json=_payload(price_tiers=TIERS), headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    page = client.get(f"/group-buys/{r.json()['id']}").json()
    assert page["price_tiers"] == [
        {"min_units": 10, "price": "80.00"},
        {"min_units": 30, "price": "70.00"},
    ]
    assert Decimal(page["current_unit_price"]) == Decimal("90")
    assert page["next_tier"] == {"units_needed": 10, "price": "80.00"}
    assert page["final_price_per_unit"] is None
    assert page["payment_open"] is False  # open, not funded


def test_create_without_tiers_is_unchanged(client, db):
    _, user = _owner(db)
    r = client.post("/group-buys", json=_payload(), headers=auth_header(user))
    assert r.status_code == 201, r.text
    page = client.get(f"/group-buys/{r.json()['id']}").json()
    assert page["price_tiers"] is None
    assert page["next_tier"] is None
    assert Decimal(page["current_unit_price"]) == Decimal("90")
    assert db.get(GroupBuy, r.json()["id"]).price_tiers is None


@pytest.mark.parametrize(
    ("tiers", "extra", "message"),
    [
        (
            [{"min_units": 10, "price": 80}, {"min_units": 10, "price": 70}],
            {},
            TIERS_UNITS_ORDER,
        ),
        (
            [{"min_units": 10, "price": 80}, {"min_units": 5, "price": 70}],
            {},
            TIERS_UNITS_ORDER,
        ),
        (
            [{"min_units": 10, "price": 90}],
            {},
            TIERS_PRICE_ORDER,
        ),  # not below the group price
        (
            [{"min_units": 10, "price": 80}, {"min_units": 20, "price": 85}],
            {},
            TIERS_PRICE_ORDER,
        ),
        ([{"min_units": 50, "price": 80}], {"max_units": 40}, TIERS_OVER_MAX_UNITS),
        (
            [{"min_units": 3, "price": 80}],
            {},
            TIERS_FIRST_ABOVE_MIN,
        ),  # min_participants 3
        (
            [{"min_units": 5 * i, "price": 90 - 5 * i} for i in range(1, 5)],
            {},
            TIERS_TOO_MANY,
        ),
    ],
)
def test_bad_tiers_are_refused_in_hebrew(client, db, tiers, extra, message):
    _, user = _owner(db)
    r = client.post(
        "/group-buys",
        json=_payload(price_tiers=tiers, **extra),
        headers=auth_header(user),
    )
    assert r.status_code == 422, r.text
    assert message in r.text
    assert db.query(GroupBuy).count() == 0


def test_more_than_three_tiers_is_refused(client, db):
    _, user = _owner(db)
    tiers = [{"min_units": 5 * i, "price": 90 - 5 * i} for i in range(1, 5)]
    r = client.post(
        "/group-buys", json=_payload(price_tiers=tiers), headers=auth_header(user)
    )
    assert r.status_code == 422


# --- payment gate ---------------------------------------------------------------


def test_funded_tiered_group_keeps_payment_closed_until_the_freeze(client, db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 12)
    assert client.get(f"/group-buys/{gb.id}").json()["payment_open"] is False
    expiry.freeze_tier_prices(db, now=NOW)
    page = client.get(f"/group-buys/{gb.id}").json()
    assert page["payment_open"] is True
    assert Decimal(page["final_price_per_unit"]) == Decimal("80")
    assert page["next_tier"] is None


def test_funded_group_without_tiers_opens_payment_at_once(client, db):
    producer, _ = _owner(db)
    gb = _group(db, producer, tiers=None, delta=timedelta(days=2))
    _join(db, gb, 2)
    assert client.get(f"/group-buys/{gb.id}").json()["payment_open"] is True


# --- freeze -----------------------------------------------------------------------


def test_freeze_stamps_the_reached_tier_and_mails_each_participant(db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 20, "a@example.com")
    _join(db, gb, 12, "b@example.com")  # 32 units: the 30 tier
    assert expiry.freeze_tier_prices(db, now=NOW) == 1
    db.refresh(gb)
    assert gb.final_price_per_unit == Decimal("70.00")
    told = {m[0] for m in mails}
    assert len(mails) == 3  # the two members and the business (MEH-4467)
    assert {"a@example.com", "b@example.com"} < told
    assert "המחיר הסופי ליחידה: 70₪ (במקום 90₪)" in mails[0][2]
    assert str(gb.id) in mails[0][2]


def test_freeze_below_every_tier_says_the_group_price_without_instead(db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 3)
    expiry.freeze_tier_prices(db, now=NOW)
    db.refresh(gb)
    assert gb.final_price_per_unit == Decimal("90")
    assert "המחיר הסופי ליחידה: 90₪." in mails[0][2]
    assert "במקום" not in mails[0][2]


def test_second_run_stamps_and_sends_nothing(db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 12)
    expiry.freeze_tier_prices(db, now=NOW)
    mails.clear()
    assert expiry.freeze_tier_prices(db, now=NOW) == 0
    assert mails == []


@pytest.mark.parametrize(
    ("status", "tiers", "delta"),
    [
        ("open", TIERS, timedelta(hours=-1)),  # the expiry job's, not this one's
        ("funded", None, timedelta(hours=-1)),  # no tiers: nothing to freeze
        ("funded", TIERS, timedelta(hours=1)),  # deadline not reached
        ("fulfilled", TIERS, timedelta(hours=-1)),
    ],
)
def test_other_groups_are_left_alone(db, mails, status, tiers, delta):
    producer, _ = _owner(db)
    gb = _group(db, producer, status=status, tiers=tiers, delta=delta)
    _join(db, gb, 12)
    assert expiry.freeze_tier_prices(db, now=NOW) == 0
    db.refresh(gb)
    assert gb.final_price_per_unit is None
    assert mails == []


# --- review fixes (Fable, 8/12) -----------------------------------------------------


def test_marking_fulfilled_before_the_job_freezes_the_price_the_ledger_used(client, db):
    producer, user = _owner(db)
    gb = _group(db, producer, delta=timedelta(hours=-1))
    leaver = _join(db, gb, 8)
    _join(db, gb, 4)  # 12 units: the 10 tier
    r = client.patch(
        f"/group-buys/{gb.id}/status",
        json={"status": "fulfilled"},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    db.refresh(gb)
    assert gb.final_price_per_unit == Decimal("80.00")
    assert sorted(e.base_amount_agorot for e in db.query(BillableEvent).all()) == [
        32000,
        64000,
    ]
    # The page keeps that price after a participant's row goes (account deleted).
    db.query(GroupBuyCommit).filter(GroupBuyCommit.user_id == leaver.id).delete()
    db.commit()
    assert (
        Decimal(client.get(f"/group-buys/{gb.id}").json()["current_unit_price"]) == 80
    )


def test_frozen_price_is_what_the_page_reads_after_units_change(client, db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    commit_user = _join(db, gb, 12)
    expiry.freeze_tier_prices(db, now=NOW)
    db.query(GroupBuyCommit).filter(GroupBuyCommit.user_id == commit_user.id).delete()
    db.commit()
    assert (
        Decimal(client.get(f"/group-buys/{gb.id}").json()["current_unit_price"]) == 80
    )


def test_no_refund_is_owed_before_a_tiered_price_is_frozen(db, mails):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    _join(db, gb, 12)
    gb.funded_notified_at = NOW
    db.commit()
    db.refresh(gb)
    assert _gb_could_be_paid(gb) is False  # the link was never shown
    gb.final_price_per_unit = Decimal("80")
    db.commit()
    db.refresh(gb)
    assert _gb_could_be_paid(gb) is True
    plain = _group(db, producer, tiers=None, delta=timedelta(days=2))
    assert _gb_could_be_paid(plain) is True  # funded, no tiers: unchanged


def test_a_tier_above_a_lowered_unit_cap_is_never_promised(client, db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    _join(db, gb, 12)
    gb.max_units = 25  # the business lowered the cap after creating
    db.commit()
    assert client.get(f"/group-buys/{gb.id}").json()["next_tier"] is None


def test_the_mcp_row_reads_the_price_now(db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    _join(db, gb, 12)
    db.refresh(gb)
    assert mcp_activities._group_buy_row(gb, set())["price_per_unit"]["group"] == 80.0


def test_a_group_back_to_open_closes_payment(client, db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    gb.final_price_per_unit = Decimal("80")
    gb.status = "open"
    db.commit()
    assert client.get(f"/group-buys/{gb.id}").json()["payment_open"] is False


# --- a cap below the goal (MEH-4467) --------------------------------------------


@pytest.mark.parametrize(
    ("cap", "says"),
    [
        ("max_participants", "לא יכול להיות קטן מהיעד (10 משתתפים)"),
        ("max_units", "לא יכול להיות קטן ממספר המשתתפים שביעד (10)"),
    ],
)
def test_a_cap_below_the_goal_is_refused(client, db, cap, says):
    """The group could never reach its goal, and the deadline job would cancel
    it for everyone who joined."""
    _, user = _owner(db)
    res = client.post(
        "/group-buys",
        json=_payload(min_participants=10, **{cap: 9}),
        headers=auth_header(user),
    )
    assert res.status_code == 422, res.text
    assert says in res.text
    assert db.query(GroupBuy).count() == 0


@pytest.mark.parametrize("cap", ["max_participants", "max_units"])
def test_a_cap_equal_to_the_goal_opens(client, db, cap):
    _, user = _owner(db)
    res = client.post(
        "/group-buys",
        json=_payload(min_participants=10, **{cap: 10}),
        headers=auth_header(user),
    )
    assert res.status_code == 201, res.text
