"""MEH-4200 — the business adds an order it took by phone, WhatsApp or at the
stall, through the order form a buyer uses.

Built on the MEH-3263 fixtures (Shop, slot_of, valid_order_payload). What is
held here: the order is written as the business (no code, no account), born
confirmed, counted like any order, and owes no message; the body may name only
the caller's own business.
"""

import uuid
from datetime import time, timedelta
from types import SimpleNamespace

from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services.product_order_buyer_scope import own_orders_clause
from app.utils.clock import ISRAEL_TZ, utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import PHONE_STORED, stored_order
from tests.test_meh3263_order_route import Shop, slot_of, valid_order_payload

flag_on = route.flag_on
sent = route.sent

URL = "/producers/me/product-orders/manual"


def _add(client, shop, headers=None, **over):
    body = valid_order_payload(
        shop, over.pop("slot_start", None) or slot_of(client, shop), None, **over
    )
    body.pop("code")
    return client.post(URL, json=body, headers=headers or shop.headers)


def _owed(db, order_id) -> list[str]:
    rows = db.query(ProductOrderNotification).filter_by(order_id=order_id).all()
    return sorted(r.kind for r in rows)


def test_an_owner_order_is_born_confirmed_with_no_code(client, db, flag_on):
    shop = Shop(db)
    res = _add(client, shop, customer_name="יוסי מהטלפון")
    assert res.status_code == 201, res.text
    out = res.json()
    assert out["status"] == "confirmed"
    assert out["source"] == "owner"
    assert out["status_token"]
    db.expire_all()
    order = db.get(ProductOrder, uuid.UUID(out["id"]))
    assert order.source == "owner"
    # The owner wrote it for someone else: no account on the order.
    assert order.user_id is None
    assert order.final_total_agorot == order.estimated_total_agorot == 5600
    assert order.pickup_code is not None
    events = (
        db.query(ProductOrderEvent)
        .filter_by(order_id=order.id)
        .order_by(ProductOrderEvent.created_at)
        .all()
    )
    assert [(e.to_status, e.actor) for e in events] == [
        ("pending", "business"),
        ("confirmed", "business"),
    ]


def test_an_owner_order_owes_no_message_but_a_site_order_does(
    client, db, flag_on, sent
):
    shop = Shop(db)
    # Control: the same business's site order owes the business its messages.
    site = route.send(client, shop, sent)
    assert site.status_code == 201, site.text
    assert "new_order" in _owed(db, uuid.UUID(site.json()["id"]))

    added = _add(client, shop, phone=route.OTHER_PHONE)
    assert added.status_code == 201, added.text
    order_id = uuid.UUID(added.json()["id"])
    assert _owed(db, order_id) == []
    # Later moves owe the buyer nothing either.
    ready = client.post(
        f"/producers/me/product-orders/{order_id}/ready", json={}, headers=shop.headers
    )
    assert ready.status_code == 200, ready.text
    assert _owed(db, order_id) == []


def test_the_buyer_cancelling_an_owner_order_tells_the_business(client, db, flag_on):
    shop = Shop(db)
    # Past the 2-hour cancel cutoff of the fixture: a slot hours away.
    added = _add(client, shop, slot_start=slot_of(client, shop, nth=6))
    assert added.status_code == 201, added.text
    token = added.json()["status_token"]
    res = client.post("/product-orders/status/cancel", json={"token": token})
    assert res.status_code == 200, res.text
    assert _owed(db, uuid.UUID(added.json()["id"])) == ["buyer_cancelled"]


def test_the_minimum_binds_buyers_not_the_owner(client, db, flag_on, sent):
    shop = Shop(db, min_order_agorot=10_000)
    assert route.send(client, shop, sent).status_code == 409
    assert _add(client, shop).status_code == 201
    quote = client.post(
        f"{URL}/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": 1}],
            "fulfilment": "pickup",
        },
        headers=shop.headers,
    )
    assert quote.status_code == 200, quote.text
    assert quote.json()["total_agorot"] == 2800


def test_the_delivery_minimum_binds_buyers_not_the_owner(client, db, flag_on, sent):
    # MEH-4467 (handover bug 9): the city's delivery minimum is hers as much
    # as her order minimum, so a phone order under it is hers to take. The
    # fee is still charged.
    from app.models.models import DeliveryArea

    shop = Shop(db)
    shop.producer.offers_delivery = True
    shop.producer.delivery_fee = 20
    db.add(DeliveryArea(producer_id=shop.producer.id, city="חיפה", min_order=100))
    db.commit()
    where = {"delivery_city": "חיפה", "delivery_address": "הרצל 1"}
    start = slot_of(client, shop, fulfilment="delivery")
    bought = route.send(
        client, shop, sent, fulfilment="delivery", slot_start=start, **where
    )
    assert bought.status_code == 409, bought.text  # control: a buyer is held to it
    added = _add(client, shop, fulfilment="delivery", slot_start=start, **where)
    assert added.status_code == 201, added.text
    order = db.get(ProductOrder, uuid.UUID(added.json()["id"]))
    assert order.delivery_fee_agorot == 2000
    quote = client.post(
        f"{URL}/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": 1}],
            "fulfilment": "delivery",
            "delivery_city": "חיפה",
        },
        headers=shop.headers,
    )
    assert quote.status_code == 200, quote.text
    assert quote.json()["delivery_fee_agorot"] == 2000


def test_the_slot_is_checked_as_for_any_order(client, db, flag_on):
    shop = Shop(db)
    res = _add(client, shop, slot_start="2020-01-01T10:00:00Z")
    assert res.status_code == 409
    assert db.query(ProductOrder).count() == 0


def test_another_business_cannot_be_named(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    body = valid_order_payload(shop, slot_of(client, shop), None)
    body.pop("code")
    res = client.post(URL, json=body, headers=other.headers)
    assert res.status_code == 404
    quote = client.post(
        f"{URL}/quote",
        json={
            "producer_id": shop.id,
            "items": [{"product_id": str(shop.bread.id), "qty": 1}],
            "fulfilment": "pickup",
        },
        headers=other.headers,
    )
    assert quote.status_code == 404
    assert db.query(ProductOrder).count() == 0


def test_signed_out_is_refused(client, db, flag_on):
    shop = Shop(db)
    body = valid_order_payload(shop, slot_of(client, shop), None)
    body.pop("code")
    assert client.post(URL, json=body).status_code == 401
    assert db.query(ProductOrder).count() == 0


def test_a_repeat_is_never_started_by_the_owner(client, db, flag_on):
    shop = Shop(db)
    res = _add(client, shop, repeat_weekly=True)
    assert res.status_code == 201, res.text
    db.expire_all()
    assert db.get(ProductOrder, uuid.UUID(res.json()["id"])).repeat_id is None


def test_owner_orders_never_count_against_a_phone(client, db, flag_on, sent):
    """Review finding: an owner order carries a phone nobody proved. Two of
    them marked no-show must not close ordering to that phone on the site."""
    shop = Shop(db)
    recent = utc_now() - timedelta(days=3)
    for _ in range(2):
        stored_order(
            db,
            shop,
            "no_show",
            closed_at=recent,
            source="owner",
            customer_phone=PHONE_STORED,
        )
    assert route.send(client, shop, sent).status_code == 201


def test_an_owner_order_is_not_hers_by_phone(client, db, flag_on):
    """Review finding: «ההזמנות שלי» matches a guest order by her verified
    phone; an owner order to that phone (maybe a typo) is not hers."""
    shop = Shop(db)
    guest = stored_order(db, shop, "confirmed", customer_phone=PHONE_STORED)
    owner = stored_order(
        db, shop, "confirmed", customer_phone=PHONE_STORED, source="owner"
    )
    later = utc_now() + timedelta(minutes=1)
    user = SimpleNamespace(id=uuid.uuid4(), phone=PHONE_STORED, phone_verified_at=later)
    seen = {o.id for o in db.query(ProductOrder).filter(own_orders_clause(user))}
    assert guest.id in seen  # control: the guest site order is hers
    assert owner.id not in seen


# --- a business that works by days (MEH-4467) ----------------------------------


def test_a_day_order_the_owner_adds_needs_the_agreed_hour(client, db, flag_on):
    """It is born confirmed, and nothing sets the hour after that: the same rule
    as confirming a day order."""
    shop = Shop(db, time_mode="day")
    res = _add(client, shop)
    assert res.status_code == 422, res.text
    assert res.json()["detail"]["code"] == "order_handover_needed"
    db.expire_all()
    assert db.query(ProductOrder).count() == 0


def test_a_day_order_the_owner_adds_keeps_the_agreed_hour(client, db, flag_on):
    shop = Shop(db, time_mode="day")
    slot = slot_of(client, shop, nth=1)
    res = _add(client, shop, slot_start=slot, handover_from="17:30")
    assert res.status_code == 201, res.text
    assert res.json()["status"] == "confirmed"
    db.expire_all()
    order = db.get(ProductOrder, uuid.UUID(res.json()["id"]))
    assert order.time_coordinated is True
    start = order.handover_start.astimezone(ISRAEL_TZ)
    end = order.handover_end.astimezone(ISRAEL_TZ)
    day = order.slot_start.astimezone(ISRAEL_TZ).date()
    assert (start.date(), start.time(), end.time()) == (day, time(17, 30), time(18, 30))


def test_an_hour_order_the_owner_adds_ignores_a_sent_hour(client, db, flag_on):
    shop = Shop(db)
    res = _add(client, shop, handover_from="17:30")
    assert res.status_code == 201, res.text
    db.expire_all()
    order = db.get(ProductOrder, uuid.UUID(res.json()["id"]))
    assert (order.time_coordinated, order.handover_start) == (False, None)
