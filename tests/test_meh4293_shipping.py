"""MEH-4293 stage 0: «משלוח לכל הארץ» — an order sent by post or courier.

A business turns it on with a fee (0 = free) and marks the products that can
travel. The menu then offers dispatch days (Sunday to Thursday, no hour), the
quote and the order route charge her fee (none at or above her threshold),
and a product she did not mark cannot go in such an order.
"""

import re
from datetime import datetime, timedelta
from pathlib import Path
from types import SimpleNamespace

import pytest

from app.models.product_orders import (
    PRODUCT_ORDER_FULFILMENTS,
    WINDOW_FULFILMENTS,
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services import order_destination_outbox as copies
from app.services import product_order_outbox as outbox
from app.services import product_order_shipping as shipping
from app.services import whatsapp
from app.services import whatsapp_templates as wt
from app.services.order_places import NO_PLACE, SlotLoad
from app.services.product_order_handover import answer_by
from app.services.product_order_slots import israel_weekday
from app.services.whatsapp_template_bodies import META_BODIES
from app.utils.clock import ISRAEL_TZ, utc_now
from tests.conftest import auth_header
from tests.test_meh3218_product_orders import _owner, valid_settings_payload
from tests import test_meh3263_order_route as route
from tests.test_meh3263_order_route import (
    Shop,
    code_for,
    stored_order,
    valid_order_payload,
)

from tests.test_meh3296_order_notifications import due_order, outcome_of, owe_now

flag_on = route.flag_on
sent = route.sent

REVISION = (
    Path(__file__).resolve().parents[1]
    / "backend"
    / "alembic"
    / "versions"
    / "20261214_0900_e5c1a7f3b9d4_meh4293_nationwide_shipping.py"
)
FEE = 3500  # 35 ₪
FREE_ABOVE = 20000  # 200 ₪


def _shipping_shop(db, *, fee=FEE, free_above=FREE_ABOVE, enabled=True, **settings):
    shop = Shop(
        db,
        shipping_enabled=enabled,
        shipping_fee_agorot=fee,
        shipping_free_above_agorot=free_above,
        shipping_transit_days=3,
        **settings,
    )
    shop.bread.ships = True  # a hard loaf, say; the cheese and wine are not marked
    db.commit()
    return shop


def _menu(client, shop):
    return client.get(f"/producers/{shop.id}/order-menu").json()


def _dispatch_days(client, shop):
    return [s for s in _menu(client, shop)["slots"] if s["fulfilment"] == "shipping"]


def _ship(client, shop, sent, items=None, **over):
    day = _dispatch_days(client, shop)[1]["start"]
    body = valid_order_payload(
        shop,
        day,
        code_for(client, shop, sent),
        **{
            "fulfilment": "shipping",
            "delivery_city": "אילת",
            "delivery_address": "הדקל 4",
            **over,
        },
    )
    if items is not None:
        body["items"] = items
    return client.post("/product-orders", json=body)


# --- the menu --------------------------------------------------------------------


def test_no_dispatch_day_while_shipping_is_off(client, db, flag_on):
    shop = _shipping_shop(db, enabled=False)
    menu = _menu(client, shop)
    assert menu["shipping"] is None
    assert not [s for s in menu["slots"] if s["fulfilment"] == "shipping"]


def test_no_dispatch_day_while_the_fee_is_not_set(client, db, flag_on):
    shop = _shipping_shop(db, fee=None)
    assert _menu(client, shop)["shipping"] is None
    assert _dispatch_days(client, shop) == []


def test_dispatch_days_are_sunday_to_thursday_with_no_hour(client, db, flag_on):
    shop = _shipping_shop(db)
    days = _dispatch_days(client, shop)
    assert days, "a business that ships offers dispatch days"
    for slot in days:
        start = datetime.fromisoformat(slot["start"]).astimezone(ISRAEL_TZ)
        assert israel_weekday(start.date()) in shipping.DISPATCH_WEEKDAYS
        assert slot["alcohol_ok"] is False
        assert (slot["location_id"], slot["zone_name"]) == (None, None)
    menu = _menu(client, shop)
    assert menu["shipping"] == {
        "fee_agorot": FEE,
        "free_above_agorot": FREE_ABOVE,
        "transit_days": 3,
    }
    ships = {p["name"]: p["ships"] for p in menu["products"]}
    assert ships["חלה"] is True and ships["גבינה"] is False


def test_the_pickup_and_delivery_slots_do_not_change(client, db, flag_on):
    off = _shipping_shop(db, enabled=False)
    before = [s for s in _menu(client, off)["slots"] if s["fulfilment"] != "shipping"]
    row = db.query(ProducerOrderSettings).filter_by(producer_id=off.producer.id).one()
    row.shipping_enabled = True
    db.commit()
    after = [s for s in _menu(client, off)["slots"] if s["fulfilment"] != "shipping"]
    assert before == after


# --- the order and the quote -------------------------------------------------------


def test_a_shipping_order_charges_the_fee_and_keeps_the_address(
    client, db, flag_on, sent
):
    shop = _shipping_shop(db)
    res = _ship(client, shop, sent)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["fulfilment"] == "shipping"
    assert body["delivery_fee_agorot"] == FEE
    assert body["delivery_city"] == "אילת"
    assert body["time_coordinated"] is False
    order = db.query(ProductOrder).one()
    assert order.delivery_address == "הדקל 4"
    assert order.pickup_location_id is None and order.delivery_zone_name is None


def test_shipping_is_free_at_the_threshold(client, db, flag_on, sent):
    shop = _shipping_shop(db, free_above=5600)  # 2 × 28 ₪ = exactly the threshold
    res = _ship(client, shop, sent)
    assert res.status_code == 201, res.text
    assert res.json()["delivery_fee_agorot"] == 0


@pytest.mark.parametrize(
    ("fee", "free_above", "expected"),
    [(3000, 20000, 20000), (3000, None, None), (0, 20000, None), (None, 20000, None)],
)
def test_the_free_shipping_line_needs_a_fee_to_waive(fee, free_above, expected):
    row = SimpleNamespace(
        shipping_fee_agorot=fee, shipping_free_above_agorot=free_above
    )
    assert (
        shipping.free_shipping_from_agorot(row, SimpleNamespace(active_offer=None))
        == expected
    )


def test_a_product_not_marked_to_ship_is_refused(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    res = _ship(
        client,
        shop,
        sent,
        items=[
            {"product_id": str(shop.bread.id), "qty": 1},
            {"product_id": str(shop.cheese.id), "qty": 1},
        ],
    )
    assert res.status_code == 409
    assert shipping.NOT_SHIPPABLE_DETAIL in res.text
    assert db.query(ProductOrder).count() == 0


def test_a_shipping_order_needs_an_address(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    res = _ship(client, shop, sent, delivery_address=None)
    assert res.status_code == 422
    assert "למשלוח צריך למלא עיר וכתובת" in res.text


def test_a_shipping_order_cannot_repeat_weekly(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    res = _ship(client, shop, sent, repeat_weekly=True)
    assert res.status_code == 422
    assert "משלוח לכל הארץ אי אפשר להזמין כל שבוע" in res.text


def test_shipping_is_refused_when_the_business_does_not_ship(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    day = _dispatch_days(client, shop)[1]["start"]
    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.shipping_enabled = False
    db.commit()
    body = valid_order_payload(
        shop,
        day,
        code_for(client, shop, sent),
        fulfilment="shipping",
        delivery_city="אילת",
        delivery_address="הדקל 4",
    )
    assert client.post("/product-orders", json=body).status_code == 409


def test_the_quote_carries_the_shipping_fee(client, db, flag_on):
    shop = _shipping_shop(db)
    body = {
        "producer_id": shop.id,
        "items": [{"product_id": str(shop.bread.id), "qty": 2}],
        "fulfilment": "shipping",
    }
    res = client.post("/product-orders/quote", json=body)
    assert res.status_code == 200, res.text
    assert res.json()["delivery_fee_agorot"] == FEE
    assert res.json()["total_agorot"] == 5600 + FEE
    assert res.json()["free_above_agorot"] == FREE_ABOVE  # MEH-4857
    body["items"] = [{"product_id": str(shop.cheese.id), "qty": 1}]
    refused = client.post("/product-orders/quote", json=body)
    assert refused.status_code == 409
    assert shipping.NOT_SHIPPABLE_DETAIL in refused.text


def test_a_confirmed_parcel_owes_no_day_before_reminder_and_cannot_be_ready(
    client, db, flag_on, sent
):
    shop = _shipping_shop(db, lead_time_hours=48)  # far enough for a reminder
    created = _ship(client, shop, sent).json()
    act = f"/producers/me/product-orders/{created['id']}"
    assert (
        client.post(f"{act}/confirm", json={}, headers=shop.headers).status_code == 200
    )
    kinds = {n.kind for n in db.query(ProductOrderNotification).all()}
    assert "confirmed" in kinds and "day_before" not in kinds
    assert client.post(f"{act}/ready", json={}, headers=shop.headers).status_code == 409
    assert (
        client.post(f"{act}/handed", json={}, headers=shop.headers).status_code == 200
    )


def test_a_parcel_cannot_be_marked_no_show(client, db, flag_on, sent, monkeypatch):
    shop = _shipping_shop(db)
    created = _ship(client, shop, sent).json()
    act = f"/producers/me/product-orders/{created['id']}"
    assert (
        client.post(f"{act}/confirm", json={}, headers=shop.headers).status_code == 200
    )
    order = db.get(ProductOrder, created["id"])
    # Long after the dispatch day: only the kind of order can refuse it.
    from app.services import product_order_actions

    monkeypatch.setattr(
        product_order_actions, "utc_now", lambda: order.slot_end.replace(year=2099)
    )
    res = client.post(f"{act}/no-show", json={}, headers=shop.headers)
    assert res.status_code == 409
    assert "order_no_show_shipping" in res.text


def test_a_parcel_is_answered_by_the_end_of_its_dispatch_day(client, db, flag_on, sent):
    shop = _shipping_shop(db)
    created = _ship(client, shop, sent).json()
    order = db.get(ProductOrder, created["id"])
    assert order.time_coordinated is False
    assert answer_by(order) == order.slot_end
    order.fulfilment = "pickup"  # control: an hour order is answered by its start
    assert answer_by(order) == order.slot_start
    db.rollback()


def test_parcels_and_pickups_at_one_hour_do_not_share_the_cap():
    start = datetime(2027, 1, 3, 6, 0)
    load = SlotLoad(
        [(start, "pickup", None, None, 3), (start, "shipping", None, None, 2)]
    )
    assert load.taken(start, "pickup", NO_PLACE) == 3
    assert load.taken(start, "shipping", NO_PLACE) == 2


# --- the owner's settings and products --------------------------------------------


def test_shipping_on_without_a_fee_is_refused(client, db, flag_on):
    owner, _ = _owner(db)
    res = client.put(
        "/producers/me/order-settings",
        json=valid_settings_payload() | {"shipping_enabled": True},
        headers=auth_header(owner),
    )
    assert res.status_code == 422
    assert "כדי לשלוח לכל הארץ צריך לכתוב כמה עולה המשלוח" in res.text


def test_the_owner_saves_shipping_and_an_older_form_keeps_it(client, db, flag_on):
    owner, _ = _owner(db)
    terms = {
        "shipping_enabled": True,
        "shipping_fee_agorot": 0,
        "shipping_free_above_agorot": None,
        "shipping_transit_days": 4,
    }
    saved = client.put(
        "/producers/me/order-settings",
        json=valid_settings_payload() | terms,
        headers=auth_header(owner),
    )
    assert saved.status_code == 200, saved.text
    assert {k: saved.json()[k] for k in terms} == terms
    older = client.put(
        "/producers/me/order-settings",
        json=valid_settings_payload(),
        headers=auth_header(owner),
    )
    assert {k: older.json()[k] for k in terms} == terms


def test_the_owner_marks_a_product_to_ship(client, db, flag_on):
    shop = Shop(db)
    res = client.put(
        f"/producers/me/products/{shop.cheese.id}/ordering",
        json={
            "is_orderable": True,
            "in_stock": True,
            "contains_alcohol": False,
            "ships": True,
        },
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert res.json()["ships"] is True
    bulk = client.patch(
        "/producers/me/products/ordering",
        json={"product_ids": [str(shop.cheese.id)], "ships": False},
        headers=shop.headers,
    )
    assert bulk.status_code == 200, bulk.text
    db.refresh(shop.cheese)
    assert shop.cheese.ships is False


def test_a_product_with_alcohol_never_ships(client, db, flag_on):
    shop = _shipping_shop(db, alcohol_licensed=True)
    res = client.put(
        f"/producers/me/products/{shop.wine.id}/ordering",
        json={
            "is_orderable": True,
            "in_stock": True,
            "contains_alcohol": True,
            "ships": True,
        },
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    assert res.json()["ships"] is False
    bulk = client.patch(
        "/producers/me/products/ordering",
        json={"product_ids": [str(shop.wine.id)], "ships": True},
        headers=shop.headers,
    )
    assert bulk.status_code == 200, bulk.text
    db.refresh(shop.wine)
    assert shop.wine.ships is False
    menu_wine = next(
        p for p in _menu(client, shop)["products"] if p["id"] == str(shop.wine.id)
    )
    assert menu_wine["ships"] is False


# --- the schema ---------------------------------------------------------------------


def test_the_revision_lists_the_model_fulfilments():
    source = REVISION.read_text(encoding="utf-8")
    literal = re.search(r'_FULFILMENTS = "(.*?)"', source)
    assert literal is not None
    assert (
        tuple(re.findall(r"'([a-z]+)'", literal.group(1))) == PRODUCT_ORDER_FULFILMENTS
    )
    # Windows have no shipping: their CHECK is the older pair.
    assert WINDOW_FULFILMENTS == ("pickup", "delivery")
    assert "shipping" not in WINDOW_FULFILMENTS


def test_a_shipping_order_row_is_accepted_by_the_database(db):
    shop = Shop(db)
    stored_order(db, shop, fulfilment="shipping", status="confirmed")
    assert db.query(ProductOrder).filter_by(fulfilment="shipping").count() == 1


# --- the WhatsApp about a parcel has a day and no hours (Refs MEH-4467) ------------


def _meta(monkeypatch, refuses=(), status=404):
    """Meta answers `status` to the templates in `refuses` and takes the rest."""
    sent = []

    def fake_wa(to, template, test_cause=False):
        sent.append(template)
        ok = type(template) not in refuses
        return whatsapp.WhatsAppSendResult(
            outcome="accepted" if ok else "failed",
            ok=ok,
            http_status=200 if ok else status,
        )

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", fake_wa)
    return sent


def _due_parcel(db, status, *, by_site=False, fulfilment="shipping"):
    shop = Shop(db)
    shop.producer.phone = "0501234567"
    # A Tuesday, 08:00–20:00: the span a parcel's slot is stored with.
    start = datetime(2099, 12, 29, 8, 0, tzinfo=ISRAEL_TZ)
    order = due_order(
        db,
        shop,
        status,
        fulfilment=fulfilment,
        slot_start=start,
        slot_end=start + timedelta(hours=12),
    )
    if by_site:
        db.add(
            ProductOrderEvent(
                order_id=order.id,
                from_status="pending",
                to_status="confirmed",
                actor="system",
            )
        )
        db.commit()
    return order


PARCEL_SENDS = pytest.mark.parametrize(
    ("kind", "status", "by_site", "parcel", "usual"),
    [
        ("new_order", "pending", False, "ProductOrderNewParcelV1", "ProductOrderNewV1"),
        (
            "new_order",
            "confirmed",
            True,
            "ProductOrderAutoParcelV1",
            "ProductOrderAutoV1",
        ),
        (
            "confirmed",
            "confirmed",
            False,
            "ProductOrderConfirmedParcelV1",
            "ProductOrderConfirmedV1",
        ),
    ],
)


@PARCEL_SENDS
def test_a_parcel_whatsapp_names_the_day_it_leaves_and_no_hours(
    db, monkeypatch, kind, status, by_site, parcel, usual
):
    sent = _meta(monkeypatch)
    row = owe_now(db, _due_parcel(db, status, by_site=by_site), kind, "whatsapp")
    outbox.dispatch_due(db)
    assert [type(t).__name__ for t in sent] == [parcel]
    assert sent[0].day == "יום שלישי 29.12"
    body = META_BODIES[sent[0].name]
    assert "החבילה יוצאת ב{{" in body and "השעות" not in body
    # One {{n}} per field, or Meta refuses the send.
    assert len(set(re.findall(r"{{[0-9]+}}", body))) == len(type(sent[0]).model_fields)
    assert outcome_of(db, row) == ("sent", None, 0)


@PARCEL_SENDS
def test_until_meta_approves_it_the_usual_message_goes_out(
    db, monkeypatch, kind, status, by_site, parcel, usual
):
    sent = _meta(monkeypatch, refuses=(getattr(wt, parcel),))
    row = owe_now(db, _due_parcel(db, status, by_site=by_site), kind, "whatsapp")
    outbox.dispatch_due(db)
    assert [type(t).__name__ for t in sent] == [parcel, usual]
    assert outcome_of(db, row) == ("sent", None, 0)


@PARCEL_SENDS
def test_a_delivery_keeps_the_message_with_hours(
    db, monkeypatch, kind, status, by_site, parcel, usual
):
    sent = _meta(monkeypatch)
    order = _due_parcel(db, status, by_site=by_site, fulfilment="delivery")
    owe_now(db, order, kind, "whatsapp")
    outbox.dispatch_due(db)
    assert [type(t).__name__ for t in sent] == [usual]


def test_an_extra_destination_gets_the_parcel_message_too(db, monkeypatch):
    sent = _meta(monkeypatch)
    order = _due_parcel(db, "pending")
    destination = SimpleNamespace(channel="whatsapp", address="972521112233")
    row = SimpleNamespace(kind="new_order")
    message = copies._compose_copy(db, row, destination, order, utc_now())
    assert message.send() == "sent"
    assert [type(t).__name__ for t in sent] == ["ProductOrderNewParcelV1"]


def test_a_change_proposed_on_the_dispatch_day_can_still_be_accepted(
    client, db, flag_on, sent, monkeypatch
):
    # MEH-4467 (handover bug 4): a parcel has no hour, so the buyer's answer
    # to a change is due by the end of the dispatch day, as answer_by says,
    # not by the start of its span (08:00), which had already passed.
    from app.services import product_order_actions

    shop = _shipping_shop(db)
    created = _ship(client, shop, sent).json()
    order = db.get(ProductOrder, created["id"])
    morning = order.slot_start + timedelta(hours=2)
    db.rollback()
    monkeypatch.setattr(product_order_actions, "utc_now", lambda: morning)
    act = f"/producers/me/product-orders/{created['id']}/propose-change"
    res = client.post(
        act, json={"total_agorot": 5000, "note": "נשארה חלה אחת"}, headers=shop.headers
    )
    assert res.status_code == 200, res.text
    order = db.get(ProductOrder, created["id"])
    assert order.expires_at > morning
    db.rollback()
    ref = {"token": created["status_token"]}
    done = client.post("/product-orders/status/accept-change", json=ref)
    assert done.status_code == 200, done.text
    assert done.json()["status"] == "confirmed"


def test_the_assistant_offers_the_same_yes_on_the_dispatch_day(monkeypatch):
    # The MCP tool checks the same deadline before it calls accept.
    from app.services import mcp_customer_orders

    day = datetime(2027, 1, 5, 6, 0)  # the span of a dispatch day, naive UTC
    order = SimpleNamespace(
        status="change_proposed",
        fulfilment="shipping",
        time_coordinated=False,
        handover_start=None,
        slot_start=day,
        slot_end=day + timedelta(hours=14),
        proposed_slot_start=None,
        proposed_slot_end=None,
        is_custom=False,
        proposed_total_agorot=5000,
    )
    monkeypatch.setattr(
        mcp_customer_orders, "utc_now", lambda: day + timedelta(hours=2)
    )
    assert mcp_customer_orders._accept_refusal(None, order, {}) is None
