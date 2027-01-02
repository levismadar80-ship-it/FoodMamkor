"""MEH-4390 — custom requests («בקשה להזמנה אישית»), the backend.

A buyer asks a business for something not on its list: a day, how many
guests, what she wants, maybe a photo. The business answers with a price
(a proposal with a total), and the buyer accepts it. The cells:

- the switch: off → 404 (as a business that takes no orders); on → the row
  is a custom order with no lines, estimate 0, the hour open, 48 h to answer;
- the day: sooner than custom_lead_days → 409, the boundary day is open,
  further than 180 days → 409, a closed date → 409;
- the body: guests 1..500, three letters of text, a photo only from a
  logged-in buyer's own upload;
- the price: a direct confirm is refused, a proposal without a total is
  refused, a proposal with a total that the buyer accepts confirms it at
  that total;
- the settings: saved, kept when an older form leaves them out, bounded;
- the business page: carries the lead days only while the switch is on;
- the messages: the business hears by email only, in request words;
- privacy: a deleted account takes the photo with it;
- the DB: a custom row without guests, or an order with guests, is refused.
"""

import uuid
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.models.models import DeliveryArea
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderNotification,
)
from app.services import image_ownership, people_photos
from app.services import product_order_actions as actions
from app.services import product_order_create as order_create
from app.services import product_order_custom as custom
from app.services import product_order_copy as order_copy
from app.services import product_order_outbox as outbox
from app.services import whatsapp_templates as wt
from app.services.product_order_privacy import release_buyer_orders
from app.utils.clock import ISRAEL_TZ, israel_today
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    PHONE,
    Shop,
    code_for,
    flag_on,
    sent,
    stored_order,
)
from tests.conftest import auth_header, make_user

OWN_PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/u/cake.jpg"


def _shop(db, **over):
    fields = {"custom_requests": True, "custom_lead_days": 3}
    fields.update(over)
    return Shop(db, **fields)


def _body(shop, code, **over) -> dict:
    body = {
        "producer_id": shop.id,
        "day": (israel_today() + timedelta(days=5)).isoformat(),
        "guests": 30,
        "text": "עוגת יום הולדת עם פרחים, בלי אגוזים",
        "fulfilment": "pickup",
        "customer_name": "דנה לוי",
        "phone": PHONE,
        "code": code,
        "idempotency_key": str(uuid.uuid4()),
    }
    body.update(over)
    return body


def _send(client, shop, sent, headers=None, **over):
    body = _body(shop, code_for(client, shop, sent), **over)
    return client.post("/product-orders/custom", json=body, headers=headers or {})


def _row(db, order_id) -> ProductOrder:
    db.expire_all()
    return db.query(ProductOrder).filter(ProductOrder.id == order_id).one()


# --- the switch and the row ---------------------------------------------------


def test_a_business_without_the_switch_takes_no_custom_request(
    client, db, flag_on, sent
):
    shop = _shop(db, custom_requests=False)
    res = _send(client, shop, sent)
    assert res.status_code == 404, res.text
    assert db.query(ProductOrder).count() == 0


def test_a_custom_request_is_an_order_with_no_lines_and_no_price(
    client, db, flag_on, sent
):
    shop = _shop(db)
    res = _send(client, shop, sent)
    assert res.status_code == 201, res.text
    created = res.json()
    assert created["status"] == "pending"
    assert created["is_custom"] is True
    assert created["guests"] == 30
    assert created["status_token"]
    assert res.headers["Cache-Control"] == "no-store"

    order = _row(db, created["id"])
    assert order.is_custom is True
    assert order.guests == 30
    assert order.items == []
    assert order.estimated_total_agorot == 0
    assert order.time_coordinated is True
    assert order.note == "עוגת יום הולדת עם פרחים, בלי אגוזים"
    assert order.inspiration_image_url is None
    # The 48 hours themselves: test_the_business_has_48_active_hours_to_answer.


def test_a_custom_request_keeps_the_cancel_window_of_its_day(client, db, flag_on, sent):
    """The same as a cart order: a longer notice set later does not shorten it."""
    shop = _shop(db, cancel_cutoff_hours=6)
    res = _send(client, shop, sent)
    assert res.status_code == 201, res.text
    assert _row(db, res.json()["id"]).cancel_cutoff_hours == 6


def test_an_owner_cannot_send_a_custom_request_to_her_own_business(
    client, db, flag_on, sent
):
    from app.services.own_business import OWN_BUSINESS_DETAIL

    shop = _shop(db)
    refused = _send(client, shop, sent, headers=shop.headers)
    assert refused.status_code == 403, refused.text
    assert refused.json()["detail"] == OWN_BUSINESS_DETAIL
    assert db.query(ProductOrder).count() == 0


# --- the day ------------------------------------------------------------------


def test_a_day_sooner_than_the_lead_is_refused_and_the_boundary_is_open(
    client, db, flag_on, sent
):
    shop = _shop(db, custom_lead_days=4)
    soon = (israel_today() + timedelta(days=3)).isoformat()
    refused = _send(client, shop, sent, day=soon)
    assert refused.status_code == 409
    assert refused.json()["detail"] == custom.custom_request_too_soon_detail(
        israel_today() + timedelta(days=4)
    )

    edge = (israel_today() + timedelta(days=4)).isoformat()
    assert _send(client, shop, sent, day=edge).status_code == 201


def test_a_day_past_180_days_is_refused(client, db, flag_on, sent):
    shop = _shop(db)
    far = (
        israel_today() + timedelta(days=custom.CUSTOM_MAX_DAYS_AHEAD + 1)
    ).isoformat()
    refused = _send(client, shop, sent, day=far)
    assert refused.status_code == 409
    assert refused.json()["detail"] == custom.TOO_FAR_DETAIL


def test_a_date_the_business_closed_is_refused(client, db, flag_on, sent):
    shop = _shop(db)
    day = israel_today() + timedelta(days=6)
    shop.producer.special_hours = {day.isoformat(): {"ranges": []}}
    db.commit()
    refused = _send(client, shop, sent, day=day.isoformat())
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"] == custom.CLOSED_DAY_DETAIL


# --- the body -----------------------------------------------------------------


@pytest.mark.parametrize(
    "over",
    [
        {"guests": 0},
        {"guests": 501},
        {"text": "?? 12"},
    ],
    ids=["no-guests", "too-many-guests", "no-letters"],
)
def test_a_request_without_guests_or_words_is_refused(client, db, flag_on, sent, over):
    shop = _shop(db)
    assert _send(client, shop, sent, **over).status_code == 422


def test_a_photo_is_taken_only_from_a_logged_in_buyers_own_upload(
    client, db, flag_on, sent
):
    shop = _shop(db)
    guest = _send(client, shop, sent, image_url=OWN_PHOTO)
    assert guest.status_code == 422
    assert guest.json()["detail"] == custom.IMAGE_DETAIL

    buyer = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
    headers = auth_header(buyer)
    elsewhere = _send(
        client, shop, sent, headers=headers, image_url="https://evil.example/x.jpg"
    )
    assert elsewhere.status_code == 422

    def photo(kind, of):
        folder = image_ownership.owner_key(of.id)
        return people_photos.url_of(people_photos.new_id(kind, folder))

    other = make_user(db, email=f"o{uuid.uuid4().hex[:8]}@example.com")
    for wrong in (photo("orders", other), photo("reviews", buyer), OWN_PHOTO):
        with pytest.raises(HTTPException) as refused:
            custom._check_image(SimpleNamespace(image_url=wrong), buyer)
        assert refused.value.status_code == 422, wrong

    hers = photo("orders", buyer)
    taken = _send(client, shop, sent, headers=headers, image_url=hers)
    assert taken.status_code == 201, taken.text
    assert _row(db, taken.json()["id"]).inspiration_image_url == hers


# --- the price ----------------------------------------------------------------


def test_the_price_comes_only_from_a_proposal_the_buyer_accepts(
    client, db, flag_on, sent
):
    shop = _shop(db)
    created = _send(client, shop, sent).json()
    act = f"/producers/me/product-orders/{created['id']}"

    confirm = client.post(f"{act}/confirm", json={}, headers=shop.headers)
    assert confirm.status_code == 409
    assert confirm.json()["detail"] == actions.CUSTOM_NEEDS_PRICE_DETAIL

    hour = {"handover_from": "10:00", "handover_to": "11:00"}
    # A new day and no total: the custom rule refuses it before the day is
    # looked up, so any day shows it.
    no_total = client.post(
        f"{act}/propose-change",
        json={"slot_start": "2030-01-01T08:00:00Z", "note": "אפשר ביום אחר", **hour},
        headers=shop.headers,
    )
    assert no_total.status_code == 422
    assert no_total.json()["detail"] == actions.CUSTOM_PROPOSAL_TOTAL_DETAIL

    priced = client.post(
        f"{act}/propose-change",
        json={"total_agorot": 45000, "note": "עוגה בשתי קומות", **hour},
        headers=shop.headers,
    )
    assert priced.status_code == 200, priced.text

    ref = {"token": created["status_token"]}
    done = client.post("/product-orders/status/accept-change", json=ref)
    assert done.status_code == 200, done.text
    order = _row(db, created["id"])
    assert order.status == "confirmed"
    assert order.final_total_agorot == 45000


# --- the settings ---------------------------------------------------------------


_SETTINGS = {
    "enabled": True,
    "auto_confirm": False,
    "auto_confirm_slot_cap": None,
    "cancel_cutoff_hours": 2,
    "shabbat_observant": False,
    "min_order_agorot": None,
    "slot_minutes": 60,
    "lead_time_hours": 0,
    "business_id_number": "512345679",
}


def test_the_owner_switches_custom_requests_on_and_an_older_form_keeps_it(
    client, db, flag_on
):
    shop = _shop(db, custom_requests=False)
    url = "/producers/me/order-settings"
    on = client.put(
        url,
        json={**_SETTINGS, "custom_requests": True, "custom_lead_days": 7},
        headers=shop.headers,
    )
    assert on.status_code == 200, on.text
    assert on.json()["custom_requests"] is True
    assert on.json()["custom_lead_days"] == 7

    older = client.put(url, json=_SETTINGS, headers=shop.headers)
    assert older.status_code == 200
    assert older.json()["custom_requests"] is True
    assert older.json()["custom_lead_days"] == 7

    for bad in (0, 31):
        res = client.put(
            url, json={**_SETTINGS, "custom_lead_days": bad}, headers=shop.headers
        )
        assert res.status_code == 422, bad


# --- the business page ----------------------------------------------------------


def test_the_business_page_carries_the_lead_days_only_while_the_switch_is_on(
    client, db, flag_on, monkeypatch
):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    shop = _shop(db, custom_lead_days=5)
    page = client.get(f"/producers/{shop.id}").json()
    assert page["custom_request_lead_days"] == 5

    row = db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    row.custom_requests = False
    db.commit()
    assert (
        client.get(f"/producers/{shop.id}").json()["custom_request_lead_days"] is None
    )


# --- the messages ---------------------------------------------------------------


def test_the_business_hears_of_a_request_by_email_and_whatsapp_in_request_words(
    client, db, flag_on, sent
):
    shop = _shop(db)
    created = _send(client, shop, sent).json()
    owed = {
        (row.kind, row.channel)
        for row in db.query(ProductOrderNotification).filter_by(order_id=created["id"])
    }
    assert ("new_order", "email") in owed
    # 8/12/2026: product_order_custom_v1 approved, so WhatsApp is owed too.
    assert ("new_order", "whatsapp") in owed
    # 8/12/2026: the reminder goes by WhatsApp too, on the approved template.
    assert ("business_reminder", "whatsapp") in owed

    order = _row(db, created["id"])
    _template, subject, body = outbox._business_text(
        "new_order", order, datetime.now(UTC)
    )
    assert subject == order_copy.CUSTOM_NEW_SUBJECT
    assert "ל-30 מוזמנים" in body
    assert "עוגת יום הולדת עם פרחים" in body
    assert "פריטים" not in body


# --- privacy ----------------------------------------------------------------------


def test_a_deleted_account_takes_the_photo_with_it(db):
    shop = _shop(db)
    buyer = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
    order = stored_order(
        db,
        shop,
        user_id=buyer.id,
        is_custom=True,
        guests=12,
        time_coordinated=True,
        inspiration_image_url=OWN_PHOTO,
    )
    release_buyer_orders(db, buyer.id)
    db.commit()
    assert _row(db, order.id).inspiration_image_url is None


# --- the DB -----------------------------------------------------------------------


@pytest.mark.parametrize(
    "fields",
    [{"is_custom": True, "guests": None}, {"is_custom": False, "guests": 10}],
    ids=["custom-without-guests", "order-with-guests"],
)
def test_the_db_refuses_guests_that_do_not_match_the_kind(db, fields):
    shop = _shop(db)
    with pytest.raises(IntegrityError):
        stored_order(db, shop, time_coordinated=True, **fields)
    db.rollback()


# --- Fable review fixes (07/12) -----------------------------------------------


def test_a_link_in_the_request_does_not_reach_the_business_email(
    client, db, flag_on, sent
):
    shop = _shop(db)
    created = _send(
        client,
        shop,
        sent,
        text="עוגה כמו בתמונה https://evil.example/x בבקשה",
        customer_name="דנה https://evil.example/n לוי",
    ).json()
    order = _row(db, created["id"])
    _t, _s, body = outbox._business_text("new_order", order, datetime.now(UTC))
    assert "evil.example" not in body
    assert "עוגה כמו בתמונה" in body


def test_the_reminder_to_the_business_is_in_request_words(client, db, flag_on, sent):
    shop = _shop(db)
    order = _row(db, _send(client, shop, sent).json()["id"])
    _t, subject, body = outbox._business_text(
        "business_reminder", order, datetime.now(UTC)
    )
    assert subject == order_copy.CUSTOM_WAITING_SUBJECT
    assert "בקשה אישית" in body
    assert "שעות" not in body


def test_a_custom_request_takes_no_seat_from_the_slot_cap(client, db, flag_on, sent):
    shop = _shop(db, auto_confirm_slot_cap=1)
    created = _send(client, shop, sent).json()
    starts = {
        s["start"]
        for s in client.get(f"/producers/{shop.id}/order-menu").json()["slots"]
        if s["fulfilment"] == "pickup"
    }
    # The request sits at the day's 08:00 Israel, which is also a slot.
    assert created["slot_start"] in starts


def test_a_price_of_zero_is_refused(client, db, flag_on, sent):
    shop = _shop(db)
    created = _send(client, shop, sent).json()
    res = client.post(
        f"/producers/me/product-orders/{created['id']}/propose-change",
        json={
            "total_agorot": 0,
            "note": "בחינם",
            "handover_from": "10:00",
            "handover_to": "11:00",
        },
        headers=shop.headers,
    )
    assert res.status_code == 422
    assert res.json()["detail"] == actions.CUSTOM_PROPOSAL_TOTAL_DETAIL


def test_accepting_never_confirms_a_custom_request_without_a_price(db):
    shop = _shop(db)
    order = stored_order(
        db,
        shop,
        status="change_proposed",
        is_custom=True,
        guests=10,
        time_coordinated=True,
        estimated_total_agorot=0,
    )
    with pytest.raises(Exception) as refused:
        actions.buyer_accept_change(db, order, actions.Actor("customer", None))
    assert refused.value.detail == actions.CUSTOM_NEEDS_PRICE_DETAIL
    db.rollback()


def test_a_delivery_request_needs_a_city_the_business_delivers_to(
    client, db, flag_on, sent
):
    shop = _shop(db)
    shop.producer.offers_delivery = True
    db.add(DeliveryArea(producer_id=shop.producer.id, city="חיפה"))
    shop.producer.delivery_fee = 30
    db.commit()
    where = {"fulfilment": "delivery", "delivery_address": "הרצל 1"}
    far = _send(client, shop, sent, delivery_city="אילת", **where)
    assert far.status_code == 409, far.text
    # Refs MEH-4467: another spelling of the same city is the same city.
    near = _send(client, shop, sent, delivery_city="Haifa", **where)
    assert near.status_code == 201, near.text
    order = _row(db, near.json()["id"])
    assert order.delivery_city == "חיפה"
    assert order.delivery_fee_agorot == 0  # part of the price she proposes


def test_an_observant_business_takes_no_request_for_shabbat(
    client, db, flag_on, sent, monkeypatch
):
    # Both clocks frozen on a Tuesday. Left on the real clock, the order path's
    # own rest check (MEH-3296) answered first whenever the suite ran on Friday
    # afternoon or Shabbat, and this test went red for that reason only.
    now = datetime(2027, 3, 2, 8, 0, tzinfo=UTC)
    monkeypatch.setattr(custom, "utc_now", lambda: now)
    monkeypatch.setattr(custom, "israel_today", lambda: date(2027, 3, 2))
    monkeypatch.setattr(order_create, "utc_now", lambda: now)
    shop = _shop(db, shabbat_observant=True)
    day = date(2027, 3, 6)  # the Saturday after
    assert day.weekday() == 5
    refused = _send(client, shop, sent, day=day.isoformat())
    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"] == custom.CLOSED_DAY_DETAIL


def test_the_business_has_48_active_hours_to_answer(
    client, db, flag_on, sent, monkeypatch
):
    # A Tuesday with no rest day in the next 48 hours; both clocks frozen.
    now = datetime(2027, 3, 2, 8, 0, tzinfo=UTC)
    monkeypatch.setattr(custom, "utc_now", lambda: now)
    monkeypatch.setattr(custom, "israel_today", lambda: date(2027, 3, 2))
    shop = _shop(db)
    created = _send(client, shop, sent, day="2027-03-09").json()
    assert _row(db, created["id"]).expires_at == now + timedelta(hours=48)


@pytest.mark.parametrize(
    "day", [date(2027, 1, 12), date(2027, 7, 13)], ids=["winter", "summer"]
)
def test_the_request_is_stored_over_the_israel_day_span(day):
    start, end = custom._day_span(day)
    local = start.replace(tzinfo=UTC).astimezone(ISRAEL_TZ)
    assert (local.date(), local.hour, local.minute) == (day, 8, 0)
    assert end - start == timedelta(hours=12)


# --- WhatsApp for a request (8/12/2026, Refs MEH-4423) -------------------------


def test_a_request_reminder_uses_the_approved_waiting_template(
    client, db, flag_on, sent
):
    shop = _shop(db)
    created = _send(client, shop, sent).json()
    order = _row(db, created["id"])
    template, subject, _body = outbox._business_text(
        "business_reminder", order, datetime.now(UTC)
    )
    assert subject == order_copy.CUSTOM_WAITING_SUBJECT
    assert isinstance(template, wt.ProductOrderWaitingV1)
    assert template.hours == str(outbox.REMIND_BUSINESS_AFTER_HOURS)


def test_a_request_first_message_has_its_own_template(client, db, flag_on, sent):
    shop = _shop(db)
    created = _send(client, shop, sent).json()
    order = _row(db, created["id"])
    template, _subject, _body = outbox._business_text(
        "new_order", order, datetime.now(UTC)
    )
    assert isinstance(template, wt.ProductOrderCustomV1)
    assert template.guests == "30"
    assert template.fulfilment in ("איסוף", "משלוח")
    assert template.link
