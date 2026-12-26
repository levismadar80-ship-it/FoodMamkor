"""MEH-3180 stage 1 — the monthly statement keeps business terms §4 to the agora.

A pure calculation, no database. Nothing is charged; BILLING_PHASE stays
"launch". The list in force by date and fractional percents are tested in
test_meh4448_survivors_pricing_limits.py, which the mutation run reads.
"""

from dataclasses import replace
from datetime import date, datetime, timedelta, timezone

import pytest

from app import pricing
from app.services.billing_statement import (
    Account,
    Booking,
    Subscription,
    add_months,
    cancel_yearly,
    charge_due,
    monthly_end_after_cancel,
    monthly_statement,
)
from app.services.billing_summary import Month
from app.utils.clock import ISRAEL_TZ

V1 = pricing.PRICE_LISTS[1]
MAR = Month(2027, 3)
JOINED_LAUNCH = date(2026, 11, 1)
LAUNCH_OVER = date(2027, 2, 1)
BILLED = date(2027, 1, 1)


@pytest.fixture(autouse=True)
def one_price_list(monkeypatch):
    """The rules are tested on list 1 alone, so a new list moves no number here."""
    for version in set(pricing.PRICE_LISTS) - {1}:
        monkeypatch.delitem(pricing.PRICE_LISTS, version)


def il(year, month, day, hour=12):
    return datetime(year, month, day, hour, tzinfo=ISRAEL_TZ)


def paid(when, shekels, version=1, status="counted"):
    """A paid booking stored the way the ledger stores it."""
    base = shekels * 100
    fee = pricing.booking_fee_agorot(base, pricing.PRICE_LISTS[version])
    return Booking("event_registration", when, 1, base, fee, version, status)


def bags(when, quantity, shekels_each, version=1):
    fee = pricing.rescue_bag_fee_agorot(quantity, pricing.PRICE_LISTS[version])
    base = quantity * shekels_each * 100
    return Booking("rescue_bag", when, quantity, base, fee, version)


def plain_account(**changes):
    """Billed, past the launch joiner's months, no subscription."""
    account = Account(
        joined_on=JOINED_LAUNCH,
        billed_from=BILLED,
        launch_over_from=LAUNCH_OVER,
        joiner_months_used=V1.launch_joiner_months,
    )
    account = replace(account, **changes)
    if "approved" in changes or account.billed_from is None:
        return account
    return replace(account, approved=[(account.billed_from, None)])


@pytest.fixture
def version_2(monkeypatch):
    """A price change on 15/3/2027: 4.5% (2.5% for a subscriber), 59 ₪."""
    v2 = replace(
        V1,
        version=2,
        effective_from="2027-03-15",
        subscription_monthly_agorot=5900,
        subscription_yearly_agorot=59000,
        paid_booking_percent=4.5,
        subscriber_booking_percent=2.5,
        threshold_paid_bookings_agorot=150000,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 2, v2)
    return v2


# ---------- threshold ----------


def test_no_bookings_owes_nothing():
    s = monthly_statement(MAR, [], plain_account())
    assert (s.bookings, s.value_agorot, s.over_threshold, s.total_agorot) == (
        0,
        0,
        False,
        0,
    )


@pytest.mark.parametrize(
    ("shekels", "total"),
    [(999, 0), (1000, 0), (1001, 5), (1200, 1000), (2000, 5000), (100000, 495000)],
)
def test_the_commission_is_only_on_the_part_above_the_threshold_and_has_no_cap(
    shekels, total
):
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), shekels)], plain_account())
    assert s.total_agorot == total


def test_bags_and_bookings_reach_the_threshold_together():
    rows = [bags(il(2027, 3, 2), 10, 30), paid(il(2027, 3, 9), 700)]
    s = monthly_statement(MAR, rows, plain_account())
    assert (s.bookings, s.over_threshold, s.commission_agorot) == (11, True, 0)
    # From here every booking pays its own whole fee.
    rows += [paid(il(2027, 3, 10), 200), bags(il(2027, 3, 11), 3, 20)]
    s = monthly_statement(MAR, rows, plain_account())
    assert s.commission_agorot == 1000 + 3 * 200


@pytest.mark.parametrize(
    ("before", "commission"),
    # Three bags of 20 ₪ each. A bag pays only if 1,000 ₪ were counted before it.
    [(939, 0), (940, 0), (941, 0), (960, 200), (979, 200), (980, 400), (1000, 600)],
)
def test_a_bag_is_never_split_and_the_one_that_crosses_pays_nothing(before, commission):
    rows = [paid(il(2027, 3, 2), before), bags(il(2027, 3, 3), 3, 20)]
    s = monthly_statement(MAR, rows, plain_account())
    assert s.commission_agorot == commission


def test_the_order_they_were_counted_in_decides_not_the_order_given():
    # Under list 1 the first 1,000 ₪ are free; the bag that came after pays.
    rows = [bags(il(2027, 3, 9), 1, 20), paid(il(2027, 3, 2), 1000)]
    for given in (rows, rows[::-1]):
        s = monthly_statement(MAR, given, plain_account())
        assert s.commission_agorot == 200


def test_taking_a_booking_out_never_raises_the_commission():
    rows = [
        bags(il(2027, 3, 1), 4, 25),
        paid(il(2027, 3, 2), 333),
        paid(il(2027, 3, 3), 0),
        paid(il(2027, 3, 4), 777),
        bags(il(2027, 3, 5), 7, 31),
        paid(il(2027, 3, 6), 1450),
        bags(il(2027, 3, 7), 2, 0),
    ]
    account = plain_account()
    whole = monthly_statement(MAR, rows, account).commission_agorot
    assert whole > 0
    for i in range(len(rows)):
        less = monthly_statement(MAR, rows[:i] + rows[i + 1 :], account)
        assert less.commission_agorot <= whole


def test_only_this_israel_months_counted_rows_enter():
    rows = [
        # 28/2 22:30 UTC is 1/3 00:30 in Israel; 31/3 21:30 UTC is 1/4 there
        # (summer time from 26/3/2027).
        paid(datetime(2027, 2, 28, 22, 30, tzinfo=timezone.utc), 2000),
        paid(datetime(2027, 3, 31, 21, 30, tzinfo=timezone.utc), 5000),
        paid(datetime(2027, 2, 28, 21, 30, tzinfo=timezone.utc), 5000),
        paid(il(2027, 3, 10), 5000, status="voided"),
    ]
    s = monthly_statement(MAR, rows, plain_account())
    assert (s.bookings, s.commission_agorot) == (1, 5000)


# ---------- before billing starts ----------


def test_a_business_without_notice_owes_nothing():
    rows = [paid(il(2027, 3, 5), 5000)]
    s = monthly_statement(MAR, rows, plain_account(billed_from=None))
    assert (s.over_threshold, s.total_agorot) == (False, 0)


def test_bookings_before_the_notice_ends_are_not_in_the_sum():
    rows = [paid(il(2027, 3, 14, 23), 5000), paid(il(2027, 3, 15, 0), 1200)]
    account = plain_account(billed_from=date(2027, 3, 15))
    s = monthly_statement(MAR, rows, account)
    # The 5,000 before the notice ended do not use up the free amount either.
    assert (s.value_agorot, s.commission_agorot) == (120000, 1000)
    s = monthly_statement(MAR, [rows[0], paid(il(2027, 3, 15, 0), 200)], account)
    assert (s.over_threshold, s.commission_agorot) == (False, 0)


def test_a_business_that_approved_nothing_owes_nothing():
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), 5000)], plain_account(approved=[]))
    assert (s.bookings, s.value_agorot, s.total_agorot) == (0, 0, 0)


@pytest.mark.parametrize(
    ("day", "counted"), [(9, False), (10, True), (19, True), (20, False)]
)
def test_an_approved_track_counts_from_its_first_day_to_its_last(day, counted):
    account = plain_account(approved=[(date(2027, 3, 10), date(2027, 3, 20))])
    s = monthly_statement(MAR, [paid(il(2027, 3, day), 2000)], account)
    assert s.commission_agorot == (5000 if counted else 0)


@pytest.mark.parametrize(
    ("ends", "months"),
    [
        (date(2027, 3, 10), []),  # rewritten before it began: covers no day
        (date(2027, 3, 11), [3]),
        (date(2027, 4, 1), [3]),
        (date(2027, 4, 2), [3, 4]),
        (None, [3, 4, 5]),
    ],
)
def test_the_months_with_an_approved_day(ends, months):
    account = plain_account(approved=[(date(2027, 3, 10), ends)])
    found = [m for m in range(1, 6) if account.has_counted_day(Month(2027, m))]
    assert found == months


def test_the_day_a_booking_was_made_is_the_israel_day():
    # 14/3 22:30 UTC is 15/3 00:30 in Israel: already billed.
    late = paid(datetime(2027, 3, 14, 22, 30, tzinfo=timezone.utc), 2000)
    s = monthly_statement(MAR, [late], plain_account(billed_from=date(2027, 3, 15)))
    assert s.commission_agorot == 5000


# ---------- a small charge ----------


@pytest.mark.parametrize(
    ("totals", "due", "carried"),
    [
        ([], 0, 0),
        ([0], 0, 0),
        ([1999], 0, 1999),
        ([2000], 2000, 0),
        ([1200, 700], 0, 1900),
        ([1200, 700, 100], 2000, 0),  # three small months, one charge
        ([1200, 900, 700], 0, 700),  # the first two were charged together
        ([1500, 0], 0, 1500),  # a month with nothing keeps it waiting
        ([1500, 4900], 6400, 0),
    ],
)
def test_a_small_charge_joins_the_next_until_together_they_reach_the_minimum(
    totals, due, carried
):
    months = [(total, V1.min_charge_agorot) for total in totals]
    assert charge_due(months) == (due, carried)


# ---------- launch joiner ----------


@pytest.mark.parametrize(
    ("used", "commission", "uses"),
    [(0, 2000, True), (11, 2000, True), (12, 5000, False)],
)
def test_a_launch_joiner_pays_the_reduced_rate_for_twelve_charged_months(
    used, commission, uses
):
    account = plain_account(joiner_months_used=used)
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), 2000)], account)
    assert (s.commission_agorot, s.subscription_fee_agorot) == (commission, 0)
    assert s.uses_joiner_month is uses


def test_a_month_with_no_charge_does_not_use_a_joiner_month():
    account = plain_account(joiner_months_used=0)
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), 1000)], account)
    assert s.uses_joiner_month is False


@pytest.mark.parametrize(("shekels", "uses"), [(1999, False), (2000, True)])
def test_a_month_under_the_smallest_charge_does_not_use_a_joiner_month(shekels, uses):
    """2% of the 999 above 1,000 is 19.98 ₪: too small to be collected (§4)."""
    account = plain_account(joiner_months_used=0)
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), shekels)], account)
    assert s.commission_agorot > 0
    assert s.uses_joiner_month is uses


def test_joining_on_the_day_the_launch_is_over_is_a_later_joiner():
    last = Account(
        joined_on=LAUNCH_OVER - timedelta(days=1), launch_over_from=LAUNCH_OVER
    )
    first_after = replace(last, joined_on=LAUNCH_OVER)
    assert last.is_launch_joiner()
    assert not first_after.is_launch_joiner()


# ---------- trial ----------


def test_a_later_joiner_pays_no_commission_for_ninety_days():
    joined = date(2027, 2, 1)  # day 90 is 1/5/2027, the 91st is 2/5
    account = Account(
        joined_on=joined,
        billed_from=joined,
        launch_over_from=LAUNCH_OVER,
        approved=[(joined, None)],
    )
    may = Month(2027, 5)
    free = joined + timedelta(days=89)
    assert free == date(2027, 5, 1)
    rows = [paid(il(2027, 5, 1, 23), 900), paid(il(2027, 5, 2, 0), 200)]
    s = monthly_statement(may, rows, account)
    # The free booking still uses up the threshold: 100 of the 200 ₪ are above.
    assert s.over_threshold
    assert s.commission_agorot == 500


# ---------- subscription ----------


def test_a_monthly_subscriber_pays_the_fee_and_the_reduced_rates():
    account = plain_account(subscriptions=[Subscription("monthly", date(2027, 1, 10))])
    rows = [paid(il(2027, 3, 5), 2000), bags(il(2027, 3, 6), 3, 20)]
    s = monthly_statement(MAR, rows, account)
    assert (s.commission_agorot, s.subscription_fee_agorot) == (2000 + 300, 4900)
    assert s.total_agorot == 7200


def test_a_subscriber_under_the_threshold_pays_only_the_fee():
    account = plain_account(subscriptions=[Subscription("monthly", date(2027, 1, 10))])
    s = monthly_statement(MAR, [paid(il(2027, 3, 5), 100)], account)
    assert (s.commission_agorot, s.total_agorot) == (0, 4900)


def test_starting_mid_month_reduces_only_the_bookings_after_it():
    account = plain_account(subscriptions=[Subscription("monthly", date(2027, 3, 15))])
    rows = [paid(il(2027, 3, 14), 2000), paid(il(2027, 3, 15), 1000)]
    s = monthly_statement(MAR, rows, account)
    assert s.commission_agorot == 5000 + 2000


def test_a_plan_begun_on_the_31st_is_charged_once_every_month():
    sub = Subscription("monthly", date(2027, 1, 31))
    account = plain_account(subscriptions=[sub])
    fees = [
        monthly_statement(Month(2027, m), [], account).subscription_fee_agorot
        for m in range(1, 7)
    ]
    assert fees == [4900] * 6


def test_a_yearly_plan_is_charged_once_and_ends_after_a_year():
    account = plain_account(subscriptions=[Subscription("yearly", date(2027, 1, 10))])
    month, fees = Month(2027, 1), []
    for _ in range(14):
        fees.append(monthly_statement(month, [], account).subscription_fee_agorot)
        month = month.next()
    assert fees == [49000] + [0] * 13
    jan = [paid(il(2028, 1, 9), 2000), paid(il(2028, 1, 10), 1000)]
    s = monthly_statement(Month(2028, 1), jan, account)
    assert s.commission_agorot == 2000 + 5000


@pytest.mark.parametrize(
    "account",
    [
        plain_account(subscriptions=[Subscription("monthly", date(2026, 12, 31))]),
        plain_account(
            billed_from=None, subscriptions=[Subscription("monthly", date(2027, 2, 1))]
        ),
        plain_account(
            subscriptions=[
                Subscription("yearly", date(2027, 1, 10)),
                Subscription("monthly", date(2027, 3, 1)),
            ]
        ),
        plain_account(
            joiner_months_used=3,
            subscriptions=[Subscription("monthly", date(2027, 3, 31))],
        ),
    ],
)
def test_an_account_that_would_pay_twice_is_refused(account):
    with pytest.raises(ValueError):
        monthly_statement(MAR, [], account)


def test_one_plan_may_begin_the_day_another_ends():
    account = plain_account(
        subscriptions=[
            Subscription("yearly", date(2027, 3, 10)),
            Subscription("monthly", date(2027, 1, 10), ends_before=date(2027, 3, 10)),
        ]
    )
    s = monthly_statement(MAR, [], account)
    assert s.subscription_fee_agorot == 49000


@pytest.mark.parametrize("yearly_first", [True, False])
def test_a_yearly_plan_cancelled_on_its_first_day_overlaps_nothing(yearly_first):
    day = date(2027, 3, 10)
    subs = [Subscription("yearly", day, ends_before=day), Subscription("monthly", day)]
    account = plain_account(subscriptions=subs if yearly_first else subs[::-1])
    s = monthly_statement(MAR, [], account)
    # The yearly fee was paid that day; cancel_yearly() refunds all of it.
    assert s.subscription_fee_agorot == 49000 + 4900
    assert cancel_yearly(day, day, 49000) == (day, 49000)


def test_an_old_month_is_recalculated_with_the_count_it_had_then():
    rows = [paid(il(2027, 3, 5), 2000)]
    first = monthly_statement(MAR, rows, plain_account(joiner_months_used=11))
    assert first.uses_joiner_month and first.commission_agorot == 2000
    # The next month starts from 12, and pays the full rate.
    april = [paid(il(2027, 4, 5), 2000)]
    account = plain_account(joiner_months_used=12)
    assert monthly_statement(Month(2027, 4), april, account).commission_agorot == 5000


# ---------- cancelling ----------


def test_a_monthly_plan_cancelled_before_it_starts_is_never_charged():
    start = date(2027, 3, 10)
    end = monthly_end_after_cancel(start, date(2027, 3, 9))
    assert end == start
    sub = Subscription("monthly", start, ends_before=end)
    s = monthly_statement(MAR, [], plain_account(subscriptions=[sub]))
    assert s.total_agorot == 0
    # On the first day the month has been paid for, so it runs to its end.
    assert monthly_end_after_cancel(start, start) == date(2027, 4, 10)


@pytest.mark.parametrize(
    ("cancelled", "ends_before"),
    [
        (date(2027, 1, 31), date(2027, 2, 28)),
        (date(2027, 2, 27), date(2027, 2, 28)),
        (date(2027, 2, 28), date(2027, 3, 31)),
        (date(2027, 4, 1), date(2027, 4, 30)),
    ],
)
def test_a_cancelled_monthly_plan_runs_to_the_end_of_the_paid_month(
    cancelled, ends_before
):
    assert monthly_end_after_cancel(date(2027, 1, 31), cancelled) == ends_before


@pytest.mark.parametrize(
    ("cancelled", "ends_before", "refund"),
    [
        (date(2027, 1, 10), date(2027, 1, 10), 49000),
        (date(2027, 1, 11), date(2027, 2, 10), 44917),  # 11 of 12 months
        (date(2027, 7, 10), date(2027, 7, 10), 24500),
        (date(2027, 12, 11), date(2028, 1, 10), 0),
        (date(2028, 5, 1), date(2028, 1, 10), 0),
    ],
)
def test_a_cancelled_yearly_plan_refunds_the_full_months_left(
    cancelled, ends_before, refund
):
    assert cancel_yearly(date(2027, 1, 10), cancelled, 49000) == (ends_before, refund)


def test_add_months_clamps_and_crosses_the_year():
    assert add_months(date(2027, 12, 31), 2) == date(2028, 2, 29)
    assert add_months(date(2027, 1, 15), 0) == date(2027, 1, 15)


# ---------- a price change in the middle of everything ----------


def test_a_booking_keeps_the_rate_it_was_made_under(version_2):
    rows = [paid(il(2027, 3, 10), 2000), paid(il(2027, 3, 20), 1000, version=2)]
    s = monthly_statement(MAR, rows, plain_account())
    assert s.commission_agorot == 5000 + 4500


def test_the_threshold_changes_from_the_next_month(version_2):
    march = monthly_statement(MAR, [paid(il(2027, 3, 20), 1200, 2)], plain_account())
    april = monthly_statement(
        Month(2027, 4), [paid(il(2027, 4, 20), 1200, 2)], plain_account()
    )
    assert (march.price_list_version, march.over_threshold) == (1, True)
    assert (april.price_list_version, april.over_threshold) == (2, False)


def test_a_monthly_plan_moves_to_the_new_price_at_its_next_period(version_2):
    account = plain_account(subscriptions=[Subscription("monthly", date(2027, 1, 10))])
    march = monthly_statement(MAR, [], account)
    april = monthly_statement(Month(2027, 4), [], account)
    assert march.subscription_fee_agorot == 4900
    assert april.subscription_fee_agorot == 5900


def test_a_yearly_plan_keeps_its_price_and_rates_until_renewal(version_2):
    first = Subscription("yearly", date(2027, 1, 10))
    renewed = Subscription("yearly", date(2028, 1, 10))
    account = plain_account(subscriptions=[first, renewed])
    kept = monthly_statement(Month(2027, 6), [paid(il(2027, 6, 5), 3500, 2)], account)
    assert kept.commission_agorot == 5000  # 2% of 2,500, not the new 2.5%
    after = monthly_statement(Month(2028, 1), [paid(il(2028, 1, 20), 3500, 2)], account)
    # January is judged by its 1st, when the first year still ran: 2.5% of 2,500.
    assert after.commission_agorot == 6250
    assert after.subscription_fee_agorot == 59000


# ---------- twelve invented businesses, six months ----------

# name → (account, paid ₪ per month January..June 2027, expected agorot per month)
_FEB = date(2027, 2, 1)
SCENARIO = {
    "never notified": (plain_account(billed_from=None), [5000] * 6, [0] * 6),
    "no bookings": (plain_account(), [0] * 6, [0] * 6),
    "always under": (plain_account(), [900] * 6, [0] * 6),
    "always over": (plain_account(), [2000] * 6, [5000] * 6),
    "in and out": (
        plain_account(),
        [1000, 999, 3000, 0, 1500, 10],
        [0, 0, 10000, 0, 2500, 0],
    ),
    "very large": (plain_account(), [80000] * 6, [395000] * 6),
    "billed from February": (
        plain_account(billed_from=_FEB),
        [2000] * 6,
        [0] + [5000] * 5,
    ),
    "joiner's last two months": (
        plain_account(joiner_months_used=10),
        [2000, 0, 2000, 2000, 2000, 2000],
        [2000, 0, 2000, 5000, 5000, 5000],
    ),
    "new joiner in trial": (
        Account(
            joined_on=_FEB,
            billed_from=_FEB,
            launch_over_from=_FEB,
            approved=[(_FEB, None)],
        ),
        [0, 2000, 2000, 2000, 2000, 2000],
        [0, 0, 0, 0, 5000, 5000],
    ),
    "monthly subscriber": (
        plain_account(subscriptions=[Subscription("monthly", _FEB)]),
        [2000] * 6,
        [5000] + [6900] * 5,
    ),
    "yearly subscriber": (
        plain_account(subscriptions=[Subscription("yearly", _FEB)]),
        [2000] * 6,
        [5000, 51000, 2000, 2000, 2000, 2000],
    ),
    "subscriber who left": (
        plain_account(
            subscriptions=[
                Subscription("monthly", BILLED, ends_before=date(2027, 4, 1))
            ]
        ),
        [500, 2000, 2000, 2000, 500, 500],
        [4900, 6900, 6900, 5000, 0, 0],
    ),
}


@pytest.mark.parametrize("name", SCENARIO)
def test_six_months_of_twelve_businesses(name):
    account, shekels, expected = SCENARIO[name]
    rows = [
        paid(il(2027, m, 15), amount) for m, amount in enumerate(shekels, 1) if amount
    ]
    totals = []
    for m in range(1, 7):
        s = monthly_statement(Month(2027, m), rows, account)
        totals.append(s.total_agorot)
        if s.uses_joiner_month:
            account = replace(
                account, joiner_months_used=account.joiner_months_used + 1
            )
    assert totals == expected


def test_the_scenario_covers_twelve_businesses():
    assert len(SCENARIO) == 12
