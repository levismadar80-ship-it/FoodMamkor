"""MEH-4448 — kill the app/services/group_buy_pricing.py mutants that
survived once the mutation harness ran for real (8/12/2026): the unit cap in
next_tier, a join with no quantity, and the payment link of a group that is
not funded. The equivalent ones (tier prices are validated strictly falling,
so `<` and `<=` agree) are explained in backend/mutation-survivors.txt.
"""

from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.services.group_buy_pricing import (
    committed_units,
    next_tier,
    payment_open,
    tiers_of,
)


def _gb(*, max_units=None, status="funded", tiers=None, final=None):
    return SimpleNamespace(
        price_per_unit_group=Decimal("12.00"),
        price_tiers=tiers
        if tiers is not None
        else [{"min_units": 30, "price": "10.00"}],
        final_price_per_unit=final,
        max_units=max_units,
        status=status,
    )


def test_a_tier_above_the_unit_cap_is_never_promised():
    # Kills `cap = None`, `getattr(None, …)` and a wrong attribute name.
    assert next_tier(_gb(max_units=20), 5) is None
    assert next_tier(_gb(max_units=None), 5) == {
        "units_needed": 25,
        "price": Decimal("10.00"),
    }


def test_a_tier_exactly_at_the_unit_cap_is_still_promised():
    # Kills `units > cap → units >= cap`.
    assert next_tier(_gb(max_units=30), 5) == {
        "units_needed": 25,
        "price": Decimal("10.00"),
    }


@pytest.mark.parametrize(("quantity", "want"), [(None, 1), (0, 1), (1, 1), (4, 4)])
def test_a_join_with_no_quantity_is_one_unit(quantity, want):
    # Kills `quantity or 1 → or 2`.
    assert committed_units([SimpleNamespace(quantity=quantity)]) == want


@pytest.mark.parametrize("status", ["open", "failed", "cancelled", "fulfilled"])
def test_payment_is_never_open_before_the_group_is_funded(status):
    # Kills `return False → return True` for a group that is not funded,
    # with or without tiers.
    assert payment_open(_gb(status=status, tiers=[])) is False
    assert payment_open(_gb(status=status, final=Decimal("10.00"))) is False


@pytest.mark.parametrize(
    "row",
    [{"min_units": 0, "price": "5.00"}, {"min_units": 20, "price": "0"}],
)
def test_a_tier_with_no_units_or_no_price_is_skipped(row):
    # Kills `or → and` and `<= 0 → < 0` in tiers_of's row check.
    gb = _gb(tiers=[row, {"min_units": 30, "price": "10.00"}])
    assert tiers_of(gb) == [(30, Decimal("10.00"))]
