"""The buyer route and queued notices distinguish agreement from pickup readiness."""

from datetime import timedelta

import pytest

from app.utils.clock import utc_now
from app.models.catalog import ProducerLocation
from app.services import product_order_outbox as outbox
from app.services.product_order_create import status_token_for, token_hash
from tests.test_meh3263_order_route import Shop
from tests.test_meh3263_order_route import flag_on  # noqa: F401
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now


def _buyer_page(client, db, order):
    token = status_token_for(str(order.idempotency_key))
    order.status_token_hash = token_hash(token)
    db.commit()
    response = client.post(
        "/product-orders/status",
        json={"token": token},
    )
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.usefixtures("flag_on")
@pytest.mark.parametrize("precision", ["exact", "approximate"])
def test_only_an_agreed_order_exposes_a_current_exact_pickup_route(
    client, db, monkeypatch, precision
):
    Wire(monkeypatch)
    shop = Shop(db)
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכנייה",
        address="הנשיא 5",
        city="זכרון יעקב",
        location_precision=precision,
    )
    db.add(point)
    db.commit()
    order = due_order(db, shop, "pending", pickup_location_id=point.id)
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None
    order.status = "confirmed"
    db.commit()
    confirmed = _buyer_page(client, db, order)
    expected = "הנשיא 5, זכרון יעקב" if precision == "exact" else None
    assert confirmed["pickup_navigation_address"] == expected

    response = client.post(
        f"/producers/me/product-orders/{order.id}/ready",
        json={},
        headers=shop.headers,
    )
    assert response.status_code == 200, response.text
    after = _buyer_page(client, db, order)
    assert after["status"] == "ready"
    assert after["pickup_navigation_address"] == expected
    if precision != "exact":
        assert "הנשיא" not in after["pickup_address"]


def _exact_primary(db, shop):
    """The shop's main address made a published street, so a pickup with no
    point has a route: each test below first shows the route is there, then
    that its one change takes it away (otherwise None proves nothing)."""
    primary = (
        db.query(ProducerLocation)
        .filter_by(producer_id=shop.producer.id, is_primary=True)
        .one()
    )
    primary.address = "הנשיא 5"
    primary.city = "זכרון יעקב"
    primary.location_precision = "exact"
    db.commit()


@pytest.mark.usefixtures("flag_on")
def test_deleted_pickup_point_text_never_becomes_a_route(client, db):
    shop = Shop(db)
    _exact_primary(db, shop)
    order = due_order(db, shop, "ready")
    assert _buyer_page(client, db, order)["pickup_navigation_address"] == "הנשיא 5, זכרון יעקב"
    order.place_label = "נקודה קודמת, הנשיא 5, זכרון יעקב"
    db.commit()
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None


@pytest.mark.usefixtures("flag_on")
def test_unpublished_shop_does_not_get_a_new_navigation_link(client, db):
    shop = Shop(db)
    _exact_primary(db, shop)
    order = due_order(db, shop, "ready")
    assert _buyer_page(client, db, order)["pickup_navigation_address"] == "הנשיא 5, זכרון יעקב"
    shop.producer.status = "pending"
    db.commit()
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None


@pytest.mark.usefixtures("flag_on")
def test_a_point_that_is_not_an_order_point_never_becomes_a_route(client, db):
    shop = Shop(db)
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכנייה",
        address="הנשיא 5",
        city="זכרון יעקב",
        location_precision="exact",
    )
    db.add(point)
    db.commit()
    order = due_order(db, shop, "ready", pickup_location_id=point.id)
    assert _buyer_page(client, db, order)["pickup_navigation_address"] == "הנשיא 5, זכרון יעקב"
    point.kind = "branch"  # a shop branch, not a place this order is picked up at
    db.commit()
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None


@pytest.mark.usefixtures("flag_on")
def test_another_business_point_never_becomes_a_route(client, db):
    shop, other = Shop(db), Shop(db)
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכנייה",
        address="הנשיא 5",
        city="זכרון יעקב",
        location_precision="exact",
    )
    db.add(point)
    db.commit()
    order = due_order(db, shop, "ready", pickup_location_id=point.id)
    assert _buyer_page(client, db, order)["pickup_navigation_address"] == "הנשיא 5, זכרון יעקב"
    point.producer_id = other.producer.id
    db.commit()
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None


@pytest.mark.parametrize(
    ("status", "outcome"),
    [
        ("change_proposed", ("sent", None, 0)),
        ("confirmed", ("skipped", "not_relevant", 0)),
        ("cancelled", ("skipped", "not_relevant", 0)),
    ],
)
def test_outbox_does_not_send_a_proposal_after_its_resolution(
    db, monkeypatch, status, outcome
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, status)
    row = owe_now(db, order, "change_proposed", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == outcome
    assert len(wire.wa) == (1 if status == "change_proposed" else 0)


def test_ready_notice_does_not_send_after_the_agreed_hour(db, monkeypatch):
    wire = Wire(monkeypatch)
    now = utc_now()
    shop = Shop(db)
    order = due_order(
        db,
        shop,
        "ready",
        slot_start=now - timedelta(hours=6),
        slot_end=now + timedelta(hours=6),
        time_coordinated=True,
        handover_start=now - timedelta(hours=2),
        handover_end=now - timedelta(hours=1),
    )
    row = owe_now(db, order, "ready", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert not wire.wa


@pytest.mark.usefixtures("flag_on")
@pytest.mark.parametrize("precision", ["exact", "approximate"])
def test_the_order_page_carries_the_points_pickup_note_once_agreed(
    client, db, monkeypatch, precision
):
    """MEH-3593: a buyer without an account gets WhatsApp only, whose templates
    cannot carry the note, so the order page does; never for an approximate
    point, whose note may name the street it hides."""
    Wire(monkeypatch)
    shop = Shop(db)
    point = ProducerLocation(
        producer_id=shop.producer.id,
        kind="pickup",
        label="צרכנייה",
        address="הנשיא 5",
        city="זכרון יעקב",
        location_precision=precision,
        pickup_note="הדלת השנייה מימין",
    )
    db.add(point)
    db.commit()
    order = due_order(db, shop, "pending", pickup_location_id=point.id)
    assert _buyer_page(client, db, order)["pickup_note"] is None
    order.status = "confirmed"
    db.commit()
    expected = "הדלת השנייה מימין" if precision == "exact" else None
    assert _buyer_page(client, db, order)["pickup_note"] == expected
