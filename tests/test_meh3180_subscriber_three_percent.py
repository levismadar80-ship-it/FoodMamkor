"""MEH-3180 — price list 2: a subscriber pays 3% instead of 2%, and the first
500 ₪ of a month (not 1,000 ₪) carry no commission.

Sapir, 23/12 and 25/12/2026: for every business, also one that joined before. Nothing
was charged yet, so nobody ever paid the 2%.
"""

from dataclasses import asdict, replace
from datetime import date, datetime, timezone

import pytest

from app import pricing
from app.services.billing_statement import (
    Account,
    Booking,
    Subscription,
    monthly_statement,
)
from app.services.billing_summary import Month

V1, V2 = pricing.PRICE_LISTS[1], pricing.PRICE_LISTS[2]


def test_list_2_changes_the_subscriber_percent_and_the_free_amount_only():
    expected = replace(
        V1,
        version=2,
        effective_from="2026-12-01",
        subscriber_booking_percent=3,
        threshold_paid_bookings_agorot=50_000,
        published_on=V2.published_on,  # shown from the release, not from 1/12
    )
    assert V2.published_on > V2.effective_from
    assert asdict(V2) == asdict(expected)


@pytest.mark.parametrize("joined", [date(2026, 11, 20), date(2027, 5, 1)])
@pytest.mark.parametrize("plan", ["monthly", "yearly", None])
def test_every_business_pays_three_percent_whenever_it_joined(joined, plan):
    """With either subscription, and in a launch joiner's months without one."""
    account = Account(
        joined_on=joined,
        billed_from=date(2027, 5, 1),
        launch_over_from=date(2027, 5, 2),
        joiner_months_used=V2.launch_joiner_months if plan else 0,
        subscriptions=[Subscription(plan, date(2027, 5, 1))] if plan else [],
        approved=[(date(2027, 5, 1), None)],
    )
    when = datetime(2027, 6, 10, 9, 0, tzinfo=timezone.utc)
    booking = Booking("product_order", when, 1, 200_000, 10_000, 2)
    # 3% of the 1,500 ₪ above the threshold.
    statement = monthly_statement(Month(2027, 6), [booking], account)
    assert statement.commission_agorot == 4500


@pytest.mark.parametrize(
    ("shekels", "commission"),
    [(500, 0), (501, 5), (900, 2000), (5000, 22_500)],
)
def test_a_month_without_a_subscription_pays_above_500(shekels, commission):
    """900 ₪ every month never paid anything under 1,000 ₪; now it is 20 ₪."""
    account = Account(
        joined_on=date(2026, 11, 20),
        billed_from=date(2027, 5, 1),
        launch_over_from=date(2027, 5, 2),
        joiner_months_used=V2.launch_joiner_months,
        approved=[(date(2027, 5, 1), None)],
    )
    when = datetime(2027, 6, 10, 9, 0, tzinfo=timezone.utc)
    fee = pricing.booking_fee_agorot(shekels * 100, V2)
    booking = Booking("product_order", when, 1, shekels * 100, fee, 2)
    statement = monthly_statement(Month(2027, 6), [booking], account)
    assert statement.commission_agorot == commission
