"""Refs MEH-4069: «כדי לקבל במועד הקרוב, שלחו את ההזמנה עד …» in the cart reminder.

The line appears only when the business states a closing time (a cutoff of its
place, notice in hours, or a product's days ahead), names the first of them to
come, and is about the nearest day the whole cart can really be ordered for.
"""

from datetime import date, datetime, time

import pytest

from app.models.catalog import Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services import cart_reminder as svc
from app.services.cart_order_by import cart_order_by
from tests.conftest import add_main_address
from tests.test_meh4069_cart_reminder import (  # noqa: F401 — fixtures
    WEEKDAY_NOON,
    _business,
    _buyer,
    _cart,
    _orders_on,
    sent,
)

# WEEKDAY_NOON is Tuesday 05/01/2027 12:00; the first window is Sunday 10:00–12:00.
SUNDAY = date(2027, 1, 10)


def _shop(db, *, lead_hours=0, observant=False, **product):
    producer, products = _business(db)
    settings = db.get(ProducerOrderSettings, producer.id) or (
        db.query(ProducerOrderSettings).filter_by(producer_id=producer.id).one()
    )
    settings.lead_time_hours = lead_hours
    settings.shabbat_observant = observant
    for key, value in product.items():
        setattr(products[0], key, value)
    db.commit()
    return producer, products


def _by(db, producer, products, qty=1):
    got = cart_order_by(
        db, producer, [(p.id, None, qty) for p in products], WEEKDAY_NOON
    )
    return got and got.replace(tzinfo=None)


def test_no_closing_time_says_nothing(db):
    assert _by(db, *_shop(db)) is None


def test_notice_in_hours_counts_back_from_the_last_hour_of_the_day(db):
    producer, products = _shop(db, lead_hours=24)
    got = _by(db, producer, products)
    assert got is not None and got.date() == date(2027, 1, 9)
    assert time(10, 0) <= got.time() < time(12, 0)


def test_a_page_that_says_two_weeks_is_counted_back_two_weeks(db):
    """The stored notice stops at 168 hours. Counted back by that alone, the
    email named a day a week after the site stopped taking the order."""
    producer, products = _shop(db, lead_hours=168)
    producer.order_lead_days = 14
    db.commit()
    got = _by(db, producer, products)
    assert got is not None and got.date() == date(2027, 1, 10)


def test_days_ahead_of_a_product_read_as_the_evening_before(db):
    producer, products = _shop(db, lead_days=2)
    assert _by(db, producer, products) == datetime(2027, 1, 8, 23, 59)


def test_the_first_of_two_closing_times_wins(db):
    producer, products = _shop(db, lead_hours=24, lead_days=3)
    assert _by(db, producer, products) == datetime(2027, 1, 7, 23, 59)


@pytest.mark.parametrize("notice", [{"lead_days": 2}, {"lead_hours": 24}])
def test_a_closing_time_on_shabbat_is_the_moment_shabbat_begins(db, notice):
    """An observant business refuses an order placed on Shabbat, so the email
    may not promise Friday 23:59 or Shabbat 11:00."""
    producer, products = _shop(db, observant=True, **notice)
    got = _by(db, producer, products)
    assert got is not None and got.date() == date(2027, 1, 8)
    assert time(13, 0) <= got.time() <= time(17, 0)


def test_the_weekly_closing_time_of_a_pickup_point(db):
    producer, products = _shop(db)
    point = add_main_address(db, producer)
    point.kind = "pickup"
    point.order_cutoff_day, point.order_cutoff_time = "חמישי", "18:00"
    for window in db.query(ProducerOrderWindow).filter_by(producer_id=producer.id):
        window.fulfilment, window.location_id = "pickup", point.id
    db.commit()
    assert _by(db, producer, products) == datetime(2027, 1, 7, 18, 0)


def test_a_day_the_product_is_not_sold_is_skipped(db):
    producer, products = _shop(db, lead_hours=24, available_from=date(2027, 1, 12))
    got = _by(db, producer, products)
    assert got is not None and got.date() == date(2027, 1, 16)


def test_a_day_with_too_little_left_is_skipped(db):
    producer, products = _shop(db, lead_hours=24, daily_limit=2)
    assert _by(db, producer, products, qty=2).date() == date(2027, 1, 9)
    assert _by(db, producer, products, qty=3) is None


def test_a_product_never_sold_on_her_days_says_nothing(db):
    producer, products = _shop(db, lead_hours=24, available_weekdays=0b0000010)
    assert _by(db, producer, products) is None


def test_every_product_of_the_cart_counts(db):
    producer, products = _shop(db, lead_hours=24)
    slow = Product(producer_id=producer.id, name="עוגה", price_min=90, lead_days=4)
    db.add(slow)
    db.commit()
    assert _by(db, producer, [*products, slow]) == datetime(2027, 1, 6, 23, 59)


@pytest.mark.parametrize(
    ("language", "line"),
    [
        ("he", "כדי לקבל במועד הקרוב, שלחו את ההזמנה עד יום שישי, 08.01, ב-23:59."),
        (
            "en",
            "To get it on the nearest date, send the order by Friday, 08.01, at 23:59.",
        ),
    ],
)
def test_the_email_says_it(db, sent, monkeypatch, language, line):  # noqa: F811
    monkeypatch.setattr(svc, "user_language", lambda user: language)
    producer, products = _shop(db, lead_days=2)
    _cart(db, _buyer(db), producer, products)
    assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}
    assert line in sent[0][2]
    assert line in sent[0][3]["html"]


def test_the_email_leaves_it_out(db, sent):  # noqa: F811
    producer, products = _shop(db)
    _cart(db, _buyer(db), producer, products)
    assert svc.send_due_reminders(db, now=WEEKDAY_NOON) == {"sent": 1}
    assert "במועד הקרוב" not in sent[0][2]
