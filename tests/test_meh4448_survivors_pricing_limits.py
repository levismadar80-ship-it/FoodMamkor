"""MEH-4448 — kill the mutants that survived in app/pricing.py and
app/limits.py once the mutation harness ran for real (8/12/2026).

Each test names the mutant it kills. The equivalent ones (a `cast()` type
string, `<= 0` vs `< 0` at zero) are explained in backend/mutation-survivors.txt.
"""

from dataclasses import replace
from datetime import date

import pytest

from app import pricing
from app.limits import cap_list
from app.pricing import (
    booking_fee_agorot,
    subscriber_bag_fee_agorot,
    subscriber_booking_fee_agorot,
)

# A price list that is NOT the current one: every rate differs, so a function
# that ignores the list it was given (`price_list and current_price_list()`)
# answers with the current rates and the test sees it.
_CUR = pricing.PRICE_LISTS[1]
_OTHER = replace(
    _CUR,
    version=_CUR.version + 1000,
    paid_booking_percent=50,
    subscriber_booking_percent=_CUR.subscriber_booking_percent + 7,
    subscriber_bag_fee_agorot=_CUR.subscriber_bag_fee_agorot + 111,
)


def test_booking_fee_one_agora_rounds_half_up_at_fifty_percent():
    # Kills `base <= 1 → 0`: 1 agora at 50% is 0.5, rounded half up to 1.
    assert booking_fee_agorot(1, _OTHER) == 1


def test_booking_fee_rounds_half_up_not_up():
    # Kills `+ 50 → + 51`: 49 × 1% = 0.49 agorot rounds down to 0;
    # with +51 it would become 1.
    one_percent = replace(_CUR, paid_booking_percent=1)
    assert booking_fee_agorot(49, one_percent) == 0
    assert booking_fee_agorot(50, one_percent) == 1


def test_subscriber_booking_fee_uses_the_list_it_is_given():
    # Kills `price_list or current → price_list and current`.
    base = 10_000
    want = (base * _OTHER.subscriber_booking_percent + 50) // 100
    assert subscriber_booking_fee_agorot(base, _OTHER) == want
    assert want != subscriber_booking_fee_agorot(base)


def test_subscriber_booking_fee_rounds_half_up_not_up():
    # Kills `+ 50 → + 51` in the subscriber rate.
    one_percent = replace(_CUR, subscriber_booking_percent=1)
    assert subscriber_booking_fee_agorot(49, one_percent) == 0
    assert subscriber_booking_fee_agorot(50, one_percent) == 1


def test_subscriber_bag_fee_uses_the_list_it_is_given():
    # Kills `price_list or current → price_list and current`.
    assert subscriber_bag_fee_agorot(3, _OTHER) == 3 * _OTHER.subscriber_bag_fee_agorot
    assert subscriber_bag_fee_agorot(3, _OTHER) != subscriber_bag_fee_agorot(3)


@pytest.mark.parametrize("value", [None, [], ["a"], ("a", "b", "c")])
def test_cap_list_lets_through_none_and_lists_up_to_the_cap(value):
    # Kills `and → or` in either place: None or a short list must come back
    # unchanged (one mutant raises on any value, the other calls len(None)).
    assert cap_list(value, 3, "יותר מדי") is value


def test_cap_list_allows_exactly_the_cap_and_refuses_one_more():
    # Kills `> cap → >= cap`.
    assert cap_list([1, 2, 3], 3, "יותר מדי") == [1, 2, 3]
    with pytest.raises(ValueError, match="יותר מדי"):
        cap_list([1, 2, 3, 4], 3, "יותר מדי")


def test_cap_list_ignores_a_string():
    # A string is not a list: its length is not a count of items.
    assert cap_list("abcdef", 3, "יותר מדי") == "abcdef"


def test_subscriber_booking_fee_on_one_agora_is_charged():
    # Kills `base <= 0 → base <= 1` in the subscriber rate: 1 agora at 50%
    # is 0.5, rounded half up to 1.
    half = replace(_CUR, subscriber_booking_percent=50)
    assert subscriber_booking_fee_agorot(1, half) == 1


def test_exempt_dealer_ceiling_picks_the_row_for_the_year(monkeypatch):
    """MEH-3739: each year gets its own row, a later year the last one, and a
    year before the table the first (kills `<=` → `<` and a lost default)."""
    monkeypatch.setattr(
        pricing, "EXEMPT_DEALER_CEILINGS_AGOROT", {2026: 100, 2027: 200}
    )
    got = {y: pricing.exempt_dealer_ceiling(y) for y in (2025, 2026, 2027, 2028)}
    assert got == {
        2025: (2026, 100),
        2026: (2026, 100),
        2027: (2027, 200),
        2028: (2027, 200),
    }


# MEH-3180: a price change on 15/3/2027, with a fractional percent.
@pytest.fixture
def version_2(monkeypatch):
    v2 = replace(
        pricing.PRICE_LISTS[1],
        version=2,
        effective_from="2027-03-15",
        paid_booking_percent=4.5,
        threshold_paid_bookings_agorot=150000,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 2, v2)
    return v2


@pytest.mark.parametrize(
    ("day", "version"),
    [
        (date(2020, 1, 1), 1),  # before the first list
        (date(2026, 11, 14), 1),
        (date(2027, 3, 14), 1),
        (date(2027, 3, 15), 2),
        (date(2030, 1, 1), 2),
    ],
)
def test_a_new_list_takes_over_on_its_own_day(version_2, day, version):
    assert pricing.price_list_on(day).version == version


def test_the_ledgers_default_rate_follows_the_israel_day(version_2, monkeypatch):
    monkeypatch.setattr(pricing, "israel_today", lambda: date(2027, 3, 14))
    assert pricing.booking_fee_agorot(10000) == 500
    monkeypatch.setattr(pricing, "israel_today", lambda: date(2027, 3, 15))
    assert pricing.booking_fee_agorot(10000) == 450


@pytest.mark.parametrize(
    ("base", "percent", "fee"),
    [
        (10000, 6.5, 650),
        (1000, 4.5, 45),
        (110, 4.5, 5),  # 4.95
        (100, 4.5, 5),  # 4.5 exactly: half goes up
        (99, 4.5, 4),  # 4.455
        (1000, 1.15, 12),  # 11.5 exactly; 1.15 itself is not exact in binary
        (10, 5, 1),  # 0.5 exactly, as before
        (9, 5, 0),
    ],
)
def test_a_fractional_percent_is_rounded_half_up(base, percent, fee):
    pl = replace(pricing.PRICE_LISTS[1], paid_booking_percent=percent)
    assert pricing.booking_fee_agorot(base, pl) == fee


def test_a_month_below_the_threshold_pays_nothing_even_on_a_tiny_amount():
    # Kills `max(… - threshold, 0) → max(…, 1)`: one agora above the line is
    # rounded away on an ordinary amount, and charged in full on a tiny one.
    assert pricing.fees_above_threshold([("product_order", 1, 1, 5)], 1000) == [0]
