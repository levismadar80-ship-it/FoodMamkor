"""MEH-4261 — the business page says whether the order form has a time to offer.

«להזמנה» and the header's «הזמנה מראש» were shown to a business that takes
site orders and has products, but no pickup or delivery time at all; the buyer
reached a form with nothing to pick. `order_slot_open` is computed from the
same slots the menu offers (product_order_menu.offered_slots), and the page
shows both only with it.
"""

import uuid
from datetime import time

import pytest

from app.config import settings
from app.models.catalog import Product
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from tests.conftest import make_producer


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _business(db, *, windows: int, enabled: bool = True):
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    producer.slug = f"bakery-{uuid.uuid4().hex[:8]}"
    db.add(
        ProducerOrderSettings(
            producer_id=producer.id, enabled=enabled, business_id_number="512345678"
        )
    )
    db.add(Product(producer_id=producer.id, name="חלה", price_min=28))
    # Every weekday, all day: whatever hour the suite runs, a slot is ahead.
    for weekday in range(7) if windows else ():
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=weekday,
                start_time=time(0),
                end_time=time(23, 59),
                fulfilment="pickup",
            )
        )
    db.commit()
    return producer


def _page(client, producer) -> dict:
    res = client.get(f"/producers/by-slug/{producer.slug}")
    assert res.status_code == 200
    return res.json()


def test_no_open_time_reads_false_while_the_business_takes_orders(client, db, flag_on):
    page = _page(client, _business(db, windows=0))
    assert page["takes_site_orders"] is True
    assert page["order_slot_open"] is False


def test_an_open_time_reads_true(client, db, flag_on):
    page = _page(client, _business(db, windows=1))
    assert page["takes_site_orders"] is True
    assert page["order_slot_open"] is True


def test_times_without_site_orders_read_false(client, db, flag_on):
    page = _page(client, _business(db, windows=1, enabled=False))
    assert page["takes_site_orders"] is False
    assert page["order_slot_open"] is False


def test_the_menu_agrees(client, db, flag_on):
    """The page's answer and the form's slots come from one function."""
    for windows in (0, 1):
        producer = _business(db, windows=windows)
        menu = client.get(f"/producers/{producer.id}/order-menu").json()
        assert _page(client, producer)["order_slot_open"] is bool(menu["slots"])


def test_the_owner_read_carries_the_same_answer(client, db, flag_on):
    """The «עריכה» contact preview shows «להזמנה» only when her page would."""
    from tests.conftest import auth_header, make_user

    for windows in (0, 1):
        producer = _business(db, windows=windows)
        owner = make_user(db, role="producer")
        owner.producer_id = producer.id
        db.commit()
        res = client.get("/producers/me", headers=auth_header(owner))
        assert res.status_code == 200, res.text
        assert res.json()["order_slot_open"] is bool(windows)


def test_a_time_the_menu_drops_reads_false(client, db, flag_on):
    """Windows in the database are not enough: a business on vacation has them,
    and offered_slots drops every one, so the page has no time to offer."""
    producer = _business(db, windows=1)
    producer.availability_state = "on_vacation"
    producer.vacation_until = None
    db.commit()
    menu = client.get(f"/producers/{producer.id}/order-menu").json()
    assert menu["slots"] == []
    assert _page(client, producer)["order_slot_open"] is False
