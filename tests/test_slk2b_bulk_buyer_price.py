"""MEH-4439 (slk item 2b): a big-buyer price in a group buy. One order of at
least `bulk_min_units` pays the lower of the group price and
`bulk_price_per_unit`; the group is priced at close like tiers.

Plan + Fable review: /mnt/project-files/slk-features/group-buy-bulk-buyer-plan.md.
"""

from datetime import timedelta
from decimal import Decimal
from types import SimpleNamespace
from uuid import uuid4

import pytest
from hypothesis import given
from hypothesis import strategies as st
from sqlalchemy.exc import IntegrityError

import app.services.group_buy_expiry as expiry
import app.services.group_buy_notifications as notifications
from app.models.billing import BillableEvent
from app.models.models import GroupBuy, GroupBuyCommit
from app.schemas.group_buys_requests import (
    BULK_PAIR,
    BULK_PRICE_ORDER,
    BULK_UNITS_RANGE,
)
from app.services import mcp_activities
from app.services.group_buy_pricing import (
    committed_units,
    group_buy_unit_price,
    participant_unit_price,
    payment_open,
)
from app.services.prepay_refunds import _gb_agorot, _gb_could_be_paid
from app.utils.clock import utc_now
from conftest import auth_header, make_producer, make_user

NOW = utc_now()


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


def _group(db, producer, *, bulk=(10, "75"), tiers=None, delta=timedelta(hours=-1)):
    gb = GroupBuy(
        producer_id=producer.id,
        title="רכש שמן",
        product_name="שמן",
        price_per_unit_regular=100,
        price_per_unit_group=90,
        min_participants=2,
        deadline=NOW + delta,
        status="funded",
        price_tiers=tiers,
        bulk_min_units=bulk[0] if bulk else None,
        bulk_price_per_unit=Decimal(bulk[1]) if bulk else None,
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


# --- the rule ---------------------------------------------------------------


def _gb(group="90", bulk_units=10, bulk_price="75", tiers=None, final=None):
    return SimpleNamespace(
        price_per_unit_group=Decimal(group),
        price_tiers=tiers,
        final_price_per_unit=None if final is None else Decimal(final),
        bulk_min_units=bulk_units,
        bulk_price_per_unit=None if bulk_price is None else Decimal(bulk_price),
        max_units=None,
        status="funded",
    )


@pytest.mark.parametrize(
    "gb, group_units, own, expected",
    [
        (_gb(), 30, 9, "90"),  # one short of the minimum: group price
        (_gb(), 30, 10, "75.00"),  # reached: bulk price
        (_gb(), 30, 40, "75.00"),
        (_gb(bulk_units=None, bulk_price=None), 30, 40, "90"),  # no bulk price
        # A tier below the bulk price wins: a big buyer never pays more.
        (_gb(tiers=[{"min_units": 20, "price": "70"}]), 25, 12, "70.00"),
        (_gb(tiers=[{"min_units": 20, "price": "80"}]), 25, 12, "75.00"),
        (_gb(final="72"), 30, 12, "72"),  # frozen below the bulk price
        (_gb(final="88"), 30, 12, "75.00"),
    ],
)
def test_participant_price_table(gb, group_units, own, expected):
    assert participant_unit_price(gb, group_units, own) == Decimal(expected)


@given(
    group=st.decimals(min_value="1.00", max_value="999.99", places=2),
    bulk=st.decimals(min_value="0.01", max_value="999.99", places=2),
    min_units=st.integers(min_value=2, max_value=100),
    own=st.integers(min_value=1, max_value=100),
    units=st.integers(min_value=0, max_value=1000),
)
def test_never_above_the_group_price(group, bulk, min_units, own, units):
    gb = _gb(group=str(group), bulk_units=min_units, bulk_price=str(bulk))
    # Independent oracle: the plain rule, written out (it implies <= group).
    expected = min(group, bulk) if own >= min_units else group
    assert participant_unit_price(gb, units, own) == expected


@given(
    group=st.decimals(min_value="2.00", max_value="999.99", places=2),
    bulk=st.decimals(min_value="0.01", max_value="999.99", places=2),
    tier=st.decimals(min_value="0.01", max_value="999.99", places=2),
    frozen=st.one_of(
        st.none(), st.decimals(min_value="0.01", max_value="999.99", places=2)
    ),
    own=st.integers(min_value=1, max_value=100),
    units=st.integers(min_value=0, max_value=1000),
)
def test_a_big_buyer_never_pays_more_than_the_group(  # noqa: PLR0913 — one draw per input
    group, bulk, tier, frozen, own, units
):
    gb = _gb(
        group=str(group),
        bulk_price=str(bulk),
        tiers=[{"min_units": 20, "price": str(tier)}],
        final=None if frozen is None else str(frozen),
    )
    group_now = group_buy_unit_price(gb, units)
    price = participant_unit_price(gb, units, own)
    assert price <= group_now
    assert price == (min(group_now, bulk) if own >= 10 else group_now)


def test_a_bulk_group_is_priced_at_close():
    gb = _gb()
    assert payment_open(gb) is False  # funded, not frozen
    gb.final_price_per_unit = Decimal("90")
    assert payment_open(gb) is True
    plain = _gb(bulk_units=None, bulk_price=None)
    assert payment_open(plain) is True  # unchanged for every existing group


# --- create -----------------------------------------------------------------


def test_create_stores_the_bulk_price_and_the_page_reads_it(client, db):
    _, user = _owner(db)
    r = client.post(
        "/group-buys",
        json=_payload(bulk_min_units=10, bulk_price_per_unit=75),
        headers=auth_header(user),
    )
    assert r.status_code == 201, r.text
    page = client.get(f"/group-buys/{r.json()['id']}").json()
    assert page["bulk_min_units"] == 10
    assert Decimal(page["bulk_price_per_unit"]) == Decimal("75")


def test_create_without_a_bulk_price_reads_none(client, db):
    _, user = _owner(db)
    r = client.post("/group-buys", json=_payload(), headers=auth_header(user))
    assert r.status_code == 201, r.text
    page = client.get(f"/group-buys/{r.json()['id']}").json()
    assert page["bulk_min_units"] is None
    assert page["bulk_price_per_unit"] is None


@pytest.mark.parametrize(
    "extra, message",
    [
        ({"bulk_min_units": 10}, BULK_PAIR),
        ({"bulk_price_per_unit": 75}, BULK_PAIR),
        ({"bulk_min_units": 1, "bulk_price_per_unit": 75}, BULK_UNITS_RANGE),
        ({"bulk_min_units": 101, "bulk_price_per_unit": 75}, BULK_UNITS_RANGE),
        (
            {"bulk_min_units": 30, "bulk_price_per_unit": 75, "max_units": 20},
            BULK_UNITS_RANGE,
        ),
        ({"bulk_min_units": 10, "bulk_price_per_unit": 90}, BULK_PRICE_ORDER),
        # 90.004 is stored as 90.00: refused here, not by the DB CHECK (a 500).
        (
            {
                "price_per_unit_group": "90.004",
                "bulk_min_units": 10,
                "bulk_price_per_unit": 90,
            },
            BULK_PRICE_ORDER,
        ),
    ],
)
def test_a_bad_bulk_price_is_refused_in_hebrew(client, db, extra, message):
    _, user = _owner(db)
    r = client.post("/group-buys", json=_payload(**extra), headers=auth_header(user))
    assert r.status_code == 422, r.text
    assert message in r.text


@pytest.mark.parametrize(
    "units, price",
    [(10, None), (None, Decimal("75")), (1, Decimal("75")), (10, Decimal("95"))],
)
def test_the_check_refuses_a_half_or_bad_pair(db, units, price):
    producer, _ = _owner(db)
    db.add(
        GroupBuy(
            producer_id=producer.id,
            title="x",
            product_name="x",
            price_per_unit_regular=100,
            price_per_unit_group=90,
            min_participants=2,
            deadline=NOW,
            status="open",
            bulk_min_units=units,
            bulk_price_per_unit=price,
        )
    )
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


# --- money ------------------------------------------------------------------


def test_payment_waits_for_the_freeze_then_each_mail_names_her_own_price(
    client, db, mails
):
    producer, _ = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 12, "big@example.com")
    _join(db, gb, 3, "small@example.com")
    assert client.get(f"/group-buys/{gb.id}").json()["payment_open"] is False
    assert expiry.freeze_tier_prices(db, now=NOW) == 1
    db.refresh(gb)
    assert gb.final_price_per_unit == Decimal("90")  # the group price; no tiers
    assert client.get(f"/group-buys/{gb.id}").json()["payment_open"] is True
    body = {to: text for to, _, text in mails}
    assert "המחיר הסופי ליחידה: 75₪ (במקום 90₪)" in body["big@example.com"]
    assert "המחיר הסופי ליחידה: 90₪." in body["small@example.com"]


def test_the_ledger_and_the_refund_charge_each_order_at_its_own_price(client, db):
    producer, user = _owner(db)
    gb = _group(db, producer)
    big = _join(db, gb, 12)
    _join(db, gb, 3)
    r = client.patch(
        f"/group-buys/{gb.id}/status",
        json={"status": "fulfilled"},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    assert sorted(e.base_amount_agorot for e in db.query(BillableEvent).all()) == [
        27000,  # 3 x 90
        90000,  # 12 x 75
    ]
    db.refresh(gb)
    commit = next(c for c in gb.commits if c.user_id == big.id)
    units = committed_units(gb.commits)
    assert _gb_agorot(gb, commit, units) == 90000  # the refund reads the same price


def test_no_refund_is_owed_before_a_bulk_group_is_frozen(db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    _join(db, gb, 12)
    gb.funded_notified_at = NOW
    db.commit()
    db.refresh(gb)
    assert _gb_could_be_paid(gb) is False


def test_the_owner_pickups_list_says_what_each_order_owes(client, db):
    producer, user = _owner(db)
    gb = _group(db, producer)
    _join(db, gb, 12)
    _join(db, gb, 3)
    url = f"/producers/me/group-buys/{gb.id}/pickups"
    before = client.get(url, headers=auth_header(user)).json()["pickups"]
    assert [p["unit_price"] for p in before] == [None, None]  # not final yet
    gb.final_price_per_unit = Decimal("90")
    db.commit()
    r = client.get(
        f"/producers/me/group-buys/{gb.id}/pickups", headers=auth_header(user)
    )
    assert r.status_code == 200, r.text
    by_qty = {p["quantity"]: Decimal(p["unit_price"]) for p in r.json()["pickups"]}
    assert by_qty == {12: Decimal("75"), 3: Decimal("90")}


def test_a_bulk_price_above_a_lowered_cap_is_not_promised(client, db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    gb.max_units = 8  # the business lowered the cap after creating
    db.commit()
    page = client.get(f"/group-buys/{gb.id}").json()
    assert page["bulk_min_units"] is None
    assert page["bulk_price_per_unit"] is None


def test_the_mcp_row_carries_the_bulk_price(db):
    producer, _ = _owner(db)
    gb = _group(db, producer, delta=timedelta(days=2))
    row = mcp_activities._group_buy_row(gb, set())
    assert row["bulk_price"] == {"min_units": 10, "per_unit": 75.0}
    plain = _group(db, producer, bulk=None, delta=timedelta(days=2))
    assert mcp_activities._group_buy_row(plain, set())["bulk_price"] is None
