"""MEH-3180 — a subscriber pays 3% from 1/4/2027; who joined before keeps 2%.

Sapir, 23/12/2026. The rate a business keeps is decided by the Israel day it
joined, and everything that charges it or tells it a price has to agree.
"""

from dataclasses import asdict, replace
from datetime import date, datetime, timezone
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent
from app.services import billing_notice, billing_summary, billing_track
from app.services.billing_statement import (
    Account,
    Booking,
    Subscription,
    monthly_statement,
)
from app.services.billing_summary import Month
from tests.conftest import make_producer

V1, V2 = pricing.PRICE_LISTS[1], pricing.PRICE_LISTS[2]
LAST_OLD, FIRST_NEW = date(2027, 3, 31), date(2027, 4, 1)
JUNE = Month(2027, 6)
IN_JUNE = datetime(2027, 6, 10, 9, 0, tzinfo=timezone.utc)
# (the day it joined, the percent it pays with a subscription)
JOINED = [(LAST_OLD, 2), (FIRST_NEW, 3)]


def test_list_2_changes_the_subscriber_percent_and_nothing_else():
    same = {"version": 2, "effective_from": "2027-04-01"}
    assert asdict(V2) == asdict(V1) | same | {"subscriber_booking_percent": 3}


@pytest.mark.parametrize(("joined", "percent"), JOINED)
def test_the_day_a_business_joined_decides_its_reduced_rate(joined, percent):
    pl = pricing.price_list_for(V2, joined)
    assert pl == replace(V2, subscriber_booking_percent=percent)


def test_a_booking_of_the_first_list_stays_at_its_rate_for_everyone():
    assert pricing.price_list_for(V1, FIRST_NEW) == V1


def test_a_rate_is_kept_through_several_lists_until_one_moves_everyone(monkeypatch):
    v3 = replace(
        V2,
        version=3,
        effective_from="2028-01-01",
        subscriber_booking_percent=4,
        subscriber_bag_fee_agorot=150,
    )
    monkeypatch.setitem(pricing.PRICE_LISTS, 3, v3)
    assert pricing.price_list_for(v3, LAST_OLD) == v3  # list 3 spares nobody
    monkeypatch.setattr(pricing, "EARLIER_JOINERS_KEEP_RATES", frozenset({2, 3}))
    kept = [
        pricing.price_list_for(v3, day)
        for day in (LAST_OLD, FIRST_NEW, date(2028, 1, 1))
    ]
    assert [p.subscriber_booking_percent for p in kept] == [2, 3, 4]
    assert [p.subscriber_bag_fee_agorot for p in kept] == [100, 100, 150]


@pytest.mark.parametrize(("joined", "percent"), JOINED)
@pytest.mark.parametrize("plan", ["monthly", "yearly", None])
def test_the_month_is_charged_at_the_rate_the_business_keeps(joined, percent, plan):
    """With either subscription, and in a launch joiner's months without one."""
    account = Account(
        joined_on=joined,
        billed_from=date(2027, 5, 1),
        launch_over_from=date(2027, 5, 1),
        joiner_months_used=V2.launch_joiner_months if plan else 0,
        subscriptions=[Subscription(plan, date(2027, 5, 1))] if plan else [],
    )
    booking = Booking("product_order", IN_JUNE, 1, 200_000, 10_000, 2)
    statement = monthly_statement(JUNE, [booking], account)
    assert statement.commission_agorot == 2000 * percent


@pytest.mark.parametrize(
    ("created_at", "percent"),
    [
        # 31/3 23:59 and 1/4 00:00 on the Israel clock (UTC+3 since 26/3/2027).
        (datetime(2027, 3, 31, 20, 59, tzinfo=timezone.utc), 2),
        (datetime(2027, 3, 31, 21, 0, tzinfo=timezone.utc), 3),
    ],
)
def test_what_the_owner_is_told_is_what_it_would_pay(db, created_at, percent):
    producer = make_producer(db)
    producer.created_at = created_at
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=2,
            kind="product_order",
            occurred_at=IN_JUNE,
            quantity=1,
            base_amount_agorot=200_000,
            fee_agorot=10_000,
            status="counted",
        )
    )
    db.commit()
    month = billing_summary.summarize(db, producer.id, JUNE)
    assert month["fee_with_subscription_agorot"] == 4900 + 2000 * percent
    prices = billing_track.prices_for(producer, 2)
    words = billing_notice.track_words("monthly", prices, joiner=False)
    assert f"ועמלה של {percent}% על הזמנה בתשלום" in words


def test_the_month_of_a_deleted_business_still_adds_up(db):
    assert billing_summary.summarize(db, uuid4(), JUNE)["bookings"] == 0
