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
def test_only_the_ready_order_exposes_a_current_exact_pickup_route(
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
    order = due_order(db, shop, "confirmed", pickup_location_id=point.id)
    before = _buyer_page(client, db, order)
    assert before["pickup_navigation_address"] is None

    response = client.post(
        f"/producers/me/product-orders/{order.id}/ready",
        json={},
        headers=shop.headers,
    )
    assert response.status_code == 200, response.text
    after = _buyer_page(client, db, order)
    assert after["status"] == "ready"
    if precision == "exact":
        assert after["pickup_navigation_address"] == "הנשיא 5, זכרון יעקב"
    else:
        assert after["pickup_navigation_address"] is None
        assert "הנשיא" not in after["pickup_address"]


@pytest.mark.usefixtures("flag_on")
def test_deleted_pickup_point_text_never_becomes_a_route(client, db):
    shop = Shop(db)
    order = due_order(db, shop, "ready")
    order.place_label = "נקודה קודמת, הנשיא 5, זכרון יעקב"
    db.commit()
    assert _buyer_page(client, db, order)["pickup_navigation_address"] is None


@pytest.mark.usefixtures("flag_on")
def test_unpublished_shop_does_not_get_a_new_navigation_link(client, db):
    shop = Shop(db)
    order = due_order(db, shop, "ready")
    shop.producer.status = "pending"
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
