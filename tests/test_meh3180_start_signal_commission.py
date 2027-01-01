"""MEH-3180: «is it time to charge?» also looks at how much would come in.

The rule asked only how many businesses reached the free amount. A business
exactly at it is «over» and pays nothing, so ten of them raised the signal for
0 shekels a month. The month also has to bring in 300 shekels, and the number shown is what each business would really pay.
"""

from datetime import date, datetime
from uuid import uuid4

import pytest

from app import pricing
from app.models.billing import BillableEvent
from app.services import billing_start_signal, billing_summary
from app.services.billing_summary import Month
from app.utils.clock import ISRAEL_TZ
from conftest import make_producer

NOV = Month(2026, 11)
FREE = pricing.PRICE_LISTS[1].threshold_paid_bookings_agorot


@pytest.fixture
def after_launch(monkeypatch):
    """Everyone joined after the launch: the plain rate."""
    monkeypatch.setattr(pricing, "LAUNCH_OVER_FROM", date(2020, 1, 1))


def _booking(db, producer, month, base, day=10, **extra):
    fields = {
        "kind": "event_registration",
        "quantity": 1,
        "fee_agorot": base * 5 // 100,
    }
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            occurred_at=datetime(month.year, month.month, day, 12, tzinfo=ISRAEL_TZ),
            base_amount_agorot=base,
            price_list_version=1,
            status="counted",
            **(fields | extra),
        )
    )


def _ten_businesses(db, base):
    for number in range(billing_summary.START_BILLING_BUSINESSES):
        producer = make_producer(db, name=f"עסק {number}")
        for month in (Month(2026, 10), NOV):
            _booking(db, producer, month, base)
    db.commit()


def test_with_no_least_commission_only_the_businesses_count(db, monkeypatch):
    monkeypatch.setattr(billing_summary, "START_BILLING_MIN_COMMISSION_AGOROT", None)
    _ten_businesses(db, FREE)
    view = billing_summary.overview(db, NOV)
    assert view["expected_commission_agorot"] == 0
    assert view["start_ready"] is True
    assert view["start_billing_min_commission_agorot"] is None


def test_the_shipped_least_commission_is_three_hundred_shekels():
    assert billing_summary.START_BILLING_MIN_COMMISSION_AGOROT == 30_000


def test_ten_businesses_that_would_pay_nothing_do_not_raise_the_signal(db, monkeypatch):
    monkeypatch.setattr(billing_summary, "START_BILLING_MIN_COMMISSION_AGOROT", 30_000)
    _ten_businesses(db, FREE)
    view = billing_summary.overview(db, NOV)
    assert view["businesses_over_two_months"] == 10
    assert view["start_ready"] is False
    assert billing_start_signal.signal_reached(view) is False


def test_the_least_commission_is_reached_at_exactly_that_amount(
    db, monkeypatch, after_launch
):
    # 10 businesses × 5% of 600 ₪ above the free amount = 300 ₪.
    _ten_businesses(db, FREE + 60_000)
    for least, ready in ((30_000, True), (30_001, False)):
        monkeypatch.setattr(
            billing_summary, "START_BILLING_MIN_COMMISSION_AGOROT", least
        )
        view = billing_summary.overview(db, NOV)
        assert view["expected_commission_agorot"] == 30_000
        assert view["start_billing_min_commission_agorot"] == least
        assert billing_start_signal.signal_reached(view) is ready


def test_a_high_commission_does_not_replace_the_ten_businesses(db, monkeypatch):
    monkeypatch.setattr(billing_summary, "START_BILLING_MIN_COMMISSION_AGOROT", 1)
    _booking(db, make_producer(db), NOV, 100 * FREE)
    db.commit()
    assert billing_summary.overview(db, NOV)["start_ready"] is False


def test_a_launch_joiner_is_expected_to_pay_the_reduced_rates(db):
    """The subscriber's percent and the smaller bag fee, on what is above the free amount."""
    producer = make_producer(db)
    _booking(db, producer, NOV, FREE, day=1)  # the free amount is used up first
    _booking(db, producer, NOV, 100_000)
    _booking(db, producer, NOV, 0, kind="rescue_bag", quantity=2, fee_agorot=400)
    db.commit()
    prices = pricing.PRICE_LISTS[1]
    view = billing_summary.overview(db, NOV)
    assert view["expected_commission_agorot"] == (
        100_000 * prices.subscriber_booking_percent // 100
        + 2 * prices.subscriber_bag_fee_agorot
    )
    # The plain rate, as before.
    assert view["would_pay_total_agorot"] == 5_000 + 400


def test_a_later_joiner_is_expected_to_pay_the_full_rates(db, after_launch):
    producer = make_producer(db)
    _booking(db, producer, NOV, FREE + 100_000)
    db.commit()
    assert billing_summary.overview(db, NOV)["expected_commission_agorot"] == 5_000


def test_the_admin_email_says_how_much_would_come_in(db):
    producer = make_producer(db)
    _booking(db, producer, NOV, FREE + 100_000)
    db.commit()
    _, body = billing_start_signal.build_email(billing_summary.overview(db, NOV))
    assert "העמלה הצפויה מכל בתי העסק בחודש הזה: 20 ₪, לפי העמלה המופחתת" in body
