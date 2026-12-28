"""MEH-4448 — kill the mutants of the quantity discount helpers
(bulk_of, reachable_bulk, participant_unit_price, MEH-4439) that survived the
first real mutation run. The equivalent ones are explained in
backend/mutation-survivors.txt.
"""

from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.services.group_buy_pricing import (
    bulk_of,
    participant_unit_price,
    reachable_bulk,
)


def _gb(*, units=10, price="8.00", max_units=None, group="10.00"):
    return SimpleNamespace(
        price_per_unit_group=Decimal(group),
        price_tiers=None,
        final_price_per_unit=None,
        bulk_min_units=units,
        bulk_price_per_unit=price,
        max_units=max_units,
        status="open",
    )


def test_an_object_without_the_bulk_fields_has_no_discount():
    # Kills a getattr with no default (AttributeError instead of None).
    assert bulk_of(SimpleNamespace()) is None
    assert bulk_of(SimpleNamespace(bulk_min_units=10)) is None


def test_a_group_without_max_units_keeps_its_discount():
    gb = SimpleNamespace(bulk_min_units=10, bulk_price_per_unit="8.00")
    assert reachable_bulk(gb) == (10, Decimal("8.00"))


@pytest.mark.parametrize(
    ("units", "price"),
    [(1, "8.00"), (2, "0"), (2, "-1")],
)
def test_a_minimum_under_two_or_a_price_not_above_zero_is_no_discount(units, price):
    assert bulk_of(_gb(units=units, price=price)) is None


def test_the_price_is_rounded_half_up_to_agorot():
    assert bulk_of(_gb(price="8.125")) == (10, Decimal("8.13"))


def test_reachable_compares_the_minimum_units_with_the_cap():
    # min 10, price 5: a cap of 8 hides it (10 > 8), a cap of exactly 10 keeps it.
    assert reachable_bulk(_gb(price="5.00", max_units=8)) is None
    assert reachable_bulk(_gb(price="5.00", max_units=10)) == (10, Decimal("5.00"))


def test_an_order_with_no_quantity_counts_as_one_unit():
    gb = _gb(units=2, price="8.00")
    assert participant_unit_price(gb, 5, 0) == Decimal("10.00")
    assert participant_unit_price(gb, 5, 2) == Decimal("8.00")
