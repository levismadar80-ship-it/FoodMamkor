"""MEH-3180 — a subscriber pays 3% instead of 2%, from price list 2.

Sapir, 23/12/2026: for every business, also one that joined before. Nothing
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


def test_list_2_changes_the_subscriber_percent_and_nothing_else():
    expected = replace(
        V1, version=2, effective_from="2027-01-01", subscriber_booking_percent=3
    )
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
    statement = monthly_statement(Month(2027, 6), [booking], account)
    assert statement.commission_agorot == 6000
