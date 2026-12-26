"""MEH-3216 stage 5b — the business page learns whether it can take an order.

The page reads `takes_site_orders` off the business it already loads, and only
then asks for the order menu. Without it, every business page would ask for a
menu that 404s for almost every business, one more read per page view against
a per-IP limit the whole E2E suite shares.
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


@pytest.fixture
def flag_off(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)


def _business(
    db,
    *,
    enabled: bool | None,
    business_id_number: str | None = "512345678",
    on_menu: bool = True,
):
    """`on_menu`: one product the order menu lists (MEH-4000 follow-up 29/11:
    takes_site_orders also needs one)."""
    producer = make_producer(db, name=f"מאפייה {uuid.uuid4().hex[:6]}")
    producer.slug = f"bakery-{uuid.uuid4().hex[:8]}"
    if enabled is not None:
        db.add(
            ProducerOrderSettings(
                producer_id=producer.id,
                enabled=enabled,
                business_id_number=business_id_number,
            )
        )
        # MEH-4561: a way to hand the order over (a priced delivery).
        producer.offers_delivery = True
        producer.delivery_fee = 20
        producer.delivery_nationwide = True
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=0,
                start_time=time(10),
                end_time=time(12),
                fulfilment="delivery",
            )
        )
    if on_menu:
        db.add(Product(producer_id=producer.id, name="חלה", price_min=28))
    db.commit()
    return producer


def _both_reads(client, producer) -> tuple[bool, bool]:
    by_id = client.get(f"/producers/{producer.id}")
    by_slug = client.get(f"/producers/by-slug/{producer.slug}")
    assert (by_id.status_code, by_slug.status_code) == (200, 200)
    return by_id.json()["takes_site_orders"], by_slug.json()["takes_site_orders"]


def test_a_business_taking_orders_says_so_on_both_reads(client, db, flag_on):
    producer = _business(db, enabled=True)
    assert _both_reads(client, producer) == (True, True)


def test_switched_on_with_nothing_on_the_menu_reads_false(client, db, flag_on):
    """MEH-4000 follow-up: no product the menu lists → no «להזמנה», no menu read."""
    producer = _business(db, enabled=True, on_menu=False)
    assert _both_reads(client, producer) == (False, False)


def test_switched_on_without_a_business_id_number_reads_false(client, db, flag_on):
    producer = _business(db, enabled=True, business_id_number=None)
    assert _both_reads(client, producer) == (False, False)


def test_ordering_switched_off_or_never_set_reads_false(client, db, flag_on):
    off = _business(db, enabled=False)
    never = _business(db, enabled=None)
    assert _both_reads(client, off) == (False, False)
    assert _both_reads(client, never) == (False, False)


def test_the_site_flag_off_hides_a_business_that_switched_ordering_on(
    client, db, flag_off
):
    producer = _business(db, enabled=True)
    assert _both_reads(client, producer) == (False, False)


def test_a_test_business_takes_orders_only_from_an_admin(client, db, flag_on):
    producer = _business(db, enabled=True)
    producer.is_test = True
    db.commit()
    # A test row is hidden from strangers; its owner and admins still read it
    # by id. Sapir's card 23/12: an admin can order from it, nobody else.
    from tests.conftest import auth_header, make_user

    admin = make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")
    owner = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    owner.producer_id = producer.id
    db.commit()
    for user, takes in ((admin, True), (owner, False)):
        res = client.get(f"/producers/{producer.id}", headers=auth_header(user))
        assert res.status_code == 200
        assert res.json()["takes_site_orders"] is takes


# MEH-3999 follow-up: the owner's own read carries the same answer, so the
# contact-card preview in «עריכה» shows the order button only when the public
# page would.
def _my_read(client, db, producer) -> bool:
    from tests.conftest import auth_header, make_user

    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    res = client.get("/producers/me", headers=auth_header(owner))
    assert res.status_code == 200, res.text
    return res.json()["takes_site_orders"]


def test_the_owner_read_says_she_takes_orders(client, db, flag_on):
    assert _my_read(client, db, _business(db, enabled=True)) is True


def test_the_owner_read_says_no_when_ordering_is_off(client, db, flag_on):
    assert _my_read(client, db, _business(db, enabled=False)) is False


def test_the_owner_read_says_no_while_the_site_flag_is_off(client, db, flag_off):
    assert _my_read(client, db, _business(db, enabled=True)) is False
