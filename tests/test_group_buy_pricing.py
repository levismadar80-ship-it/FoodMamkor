"""slk item 2 — group-buy price tiers: the pricing function every money read
uses (services/group_buy_pricing.py), and the two money readers (billing
ledger at fulfilled, prepay refund amounts) reading through it.

Property tests check against an independent oracle (testing.md MEH-3295):
the price is the minimum of the group price and every tier whose min_units
was reached, computed here without the function's loop.
"""

import json
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.services.group_buy_pricing import (
    group_buy_unit_price,
    next_tier,
    participant_unit_price,
    tier_price,
    tiers_of,
)


def _gb(group="90.00", tiers=None, final=None):
    return SimpleNamespace(
        price_per_unit_group=Decimal(group),
        price_tiers=tiers,
        final_price_per_unit=final,
    )


TIERS = [{"min_units": 10, "price": "80.00"}, {"min_units": 30, "price": "70.00"}]


def test_no_tiers_is_the_group_price_at_any_count():
    for units in (0, 1, 10, 1000):
        assert group_buy_unit_price(_gb(), units) == Decimal("90.00")
    assert next_tier(_gb(), 5) is None


def test_one_tier_reached_and_not_reached():
    gb = _gb(tiers=[{"min_units": 10, "price": "80.00"}])
    assert group_buy_unit_price(gb, 9) == Decimal("90.00")
    assert group_buy_unit_price(gb, 10) == Decimal("80.00")
    assert next_tier(gb, 9) == {"units_needed": 1, "price": Decimal("80.00")}
    assert next_tier(gb, 10) is None


def test_many_tiers_pick_the_highest_reached():
    gb = _gb(tiers=TIERS)
    assert group_buy_unit_price(gb, 29) == Decimal("80.00")
    assert group_buy_unit_price(gb, 30) == Decimal("70.00")
    assert next_tier(gb, 12) == {"units_needed": 18, "price": Decimal("70.00")}


def test_frozen_price_wins_and_never_moves():
    gb = _gb(tiers=TIERS, final=Decimal("80.00"))
    assert group_buy_unit_price(gb, 0) == Decimal("80.00")
    assert group_buy_unit_price(gb, 500) == Decimal("80.00")
    assert next_tier(gb, 0) is None


def test_malformed_stored_rows_are_skipped_not_raised():
    gb = _gb(
        tiers=[
            {"min_units": "x", "price": "1"},
            {"price": "5"},
            {"min_units": 5, "price": "-1"},
            {"min_units": 5, "price": "85"},
        ]
    )
    assert tiers_of(gb) == [(5, Decimal("85"))]
    assert group_buy_unit_price(gb, 5) == Decimal("85")


def test_a_tier_above_the_group_price_never_raises_it():
    gb = _gb(tiers=[{"min_units": 5, "price": "95.00"}])
    assert group_buy_unit_price(gb, 50) == Decimal("90.00")


_tier = st.fixed_dictionaries(
    {
        "min_units": st.integers(min_value=1, max_value=200),
        "price": st.decimals(min_value="0.01", max_value="200", places=2).map(str),
    }
)


@given(st.lists(_tier, max_size=4), st.integers(min_value=0, max_value=300))
def test_property_matches_an_independent_oracle(tiers, units):
    gb = _gb(tiers=tiers)
    oracle = min(
        [Decimal("90.00")]
        + [Decimal(t["price"]) for t in tiers if units >= t["min_units"]]
    )
    assert tier_price(gb, units) == oracle


@given(st.lists(_tier, max_size=4), st.integers(min_value=0, max_value=299))
def test_property_never_rises_with_more_units(tiers, units):
    gb = _gb(tiers=tiers)
    assert tier_price(gb, units + 1) <= tier_price(gb, units) <= Decimal("90.00")


# ── the money readers go through the function ────────────────────────────

from conftest import make_user  # noqa: E402
from test_group_buys_api import _make_group_buy, _producer_user  # noqa: E402

from app.models.billing import BillableEvent  # noqa: E402
from app.models.models import GroupBuyCommit  # noqa: E402
from app.services import billing_ledger  # noqa: E402


def _fulfilled_rows(db, tiers=None, final=None, quantities=(1, 3)):
    producer, _ = _producer_user(db)
    gb = _make_group_buy(db, producer, status="funded")  # group price 90
    gb.price_tiers = tiers
    gb.final_price_per_unit = final
    for i, qty in enumerate(quantities):
        buyer = make_user(db, email=f"tier-buyer{i}-{gb.id}@example.com")
        db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=buyer.id, quantity=qty))
    db.commit()
    db.refresh(gb)
    billing_ledger.record_group_buy_fulfilled(db, gb, gb.commits)
    db.commit()
    db.expire_all()
    return sorted(r.base_amount_agorot for r in db.query(BillableEvent).all())


def test_ledger_without_tiers_is_unchanged(db):
    # 1 × 90 and 3 × 90, in agorot — the pre-tiers behaviour.
    assert _fulfilled_rows(db) == [9000, 27000]


def test_ledger_reads_the_tier_the_group_reached(db):
    # 4 units committed ≥ min_units 4 → 80 per unit.
    assert _fulfilled_rows(db, tiers=[{"min_units": 4, "price": "80.00"}]) == [
        8000,
        24000,
    ]


def test_ledger_reads_the_frozen_price_over_the_tiers(db):
    rows = _fulfilled_rows(
        db, tiers=[{"min_units": 4, "price": "80.00"}], final=Decimal("85.00")
    )
    assert rows == [8500, 25500]


def test_a_non_finite_stored_price_is_skipped_not_raised():
    gb = _gb(
        tiers=[{"min_units": 2, "price": "NaN"}, {"min_units": 3, "price": "Infinity"}]
    )
    assert tiers_of(gb) == []
    assert group_buy_unit_price(gb, 10) == Decimal("90.00")


def test_a_three_place_price_rounds_half_up_like_the_ledger():
    gb = _gb(tiers=[{"min_units": 2, "price": "80.005"}])
    assert group_buy_unit_price(gb, 2) == Decimal("80.01")


def test_ledger_one_unit_below_the_tier_keeps_the_group_price(db):
    assert _fulfilled_rows(db, tiers=[{"min_units": 5, "price": "80.00"}]) == [
        9000,
        27000,
    ]


# ── refunds: the whole group's units decide the price, not the leaver's ──

import app.services.prepay_refunds as refunds  # noqa: E402
from conftest import auth_header  # noqa: E402
from test_meh3897_prepay_emails import ADVANCE, _group  # noqa: E402


@pytest.fixture
def refund_notes(monkeypatch):
    sent = []
    monkeypatch.setattr(
        refunds, "send_email", lambda to, s, b, **kw: sent.append((to, s, b))
    )
    return sent


def test_leave_before_a_tiered_price_is_frozen_owes_no_refund(
    client, db, refund_notes
):
    # MEH-4416 stage B (Fable review): with tiers the payment link shows only
    # after the freeze, so a leave before it owes nothing — no refund note.
    # (Before stage B this test read a refund at the tier the group reached.)
    gb, _owner, (_a, b) = _group(db, members=2, min_participants=1, info=ADVANCE)
    gb.price_tiers = [{"min_units": 3, "price": "80.00"}]
    db.commit()
    r = client.delete(f"/group-buys/{gb.id}/commit", headers=auth_header(b))
    assert r.status_code == 200, r.text
    assert refund_notes == []


def test_refund_on_cancel_reads_the_frozen_price(client, db, refund_notes):
    gb, owner, _users = _group(db, info=ADVANCE)
    gb.price_tiers = [{"min_units": 3, "price": "80.00"}]
    gb.final_price_per_unit = Decimal("85.00")
    db.commit()
    r = client.patch(
        f"/group-buys/{gb.id}/status",
        json={"status": "cancelled", "expected_status": "funded"},
        headers=auth_header(owner),
    )
    assert r.status_code == 200, r.text
    ((_to, _subject, body),) = refund_notes
    assert "• קוד 1000: 85 ₪" in body
    assert "• קוד 1001: 170 ₪" in body


# The same cases the join form is tested with (OrderRulesShared.test.jsx).
SHARED = json.loads(
    (
        Path(__file__).parent / "fixtures" / "group_buy_unit_price_cases.json"
    ).read_text(encoding="utf-8")
)["cases"]


@pytest.mark.parametrize("case", SHARED, ids=[c["name"] for c in SHARED])
def test_the_charge_is_what_the_join_form_shows(case):
    bulk = case["bulk"] or [None, None]
    gb = SimpleNamespace(
        price_per_unit_group=case["group"],
        price_tiers=[{"min_units": u, "price": p} for u, p in case["tiers"] or []],
        final_price_per_unit=case["final"],
        bulk_min_units=bulk[0],
        bulk_price_per_unit=bulk[1],
    )
    got = participant_unit_price(gb, case["committed"], case["quantity"])
    assert got == case["unit"]
