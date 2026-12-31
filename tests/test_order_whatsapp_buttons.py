"""
Module:   test_order_whatsapp_buttons
Purpose:  An order's WhatsApp goes out with its link on a button, with the
          facts of the order in it, and falls back to the text with the link
          in the body whenever Meta refuses the new one.
Touches:  the test database, through the real outbox (the send is replaced).
Does NOT: ask Meta which texts it approved, or how a phone shows them.
Related:  backend/app/services/product_order_whatsapp_buttons.py,
          whatsapp_button_templates.py, whatsapp_button_bodies.py
History:  MEH-4467 (creation)
"""

import importlib.util
import inspect
from datetime import UTC, datetime, time, timedelta
from pathlib import Path
from types import SimpleNamespace
from urllib.parse import quote

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import text

from app.config import settings
from app.database import engine
from app.models.catalog import ProducerLocation
from app.models.product_orders import (
    ProductOrderEvent,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.services import order_destination_outbox as copies
from app.services import product_order_customer_messages as preview
from app.services import product_order_news as news
from app.services import product_order_outbox as outbox
from app.services import product_order_whatsapp_buttons as buttons
from app.services import whatsapp
from app.services import whatsapp_button_bodies as bodies
from app.services import whatsapp_button_templates as bt
from app.services import whatsapp_templates as wt
from app.services.product_order_facts import buyer_link
from app.services.product_order_news import change_reminder_at
from app.utils.clock import ISRAEL_TZ, utc_now
from _test_meh3263_order_route__common import Shop, buyer_module, flag_on  # noqa: F401
from tests.conftest import make_user
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now
from tests.test_meh4424_order_destinations import STAFF_PHONE, add_destination
from tests.test_meh4424_order_destinations import owe_now as owe_copy

MIGRATION = (
    Path(__file__).parent.parent
    / "backend/alembic/versions/20261231_2000_f3a8c1e6d4b9_meh4467_change_waiting.py"
)
ADVANCE = {"link": "https://www.bitpay.co.il/app/me/abc", "timing": "advance"}


@pytest.fixture(autouse=True)
def on(monkeypatch):
    monkeypatch.setattr(buttons, "ORDER_BUTTONS_LIVE", True)
    monkeypatch.setattr(buttons, "REMINDER_BUTTONS_LIVE", True)
    _environment(monkeypatch, production=True)


def _environment(monkeypatch, production):
    """For the choice of text only: the send itself stays guarded."""
    monkeypatch.setattr(
        buttons, "outbound_guard", SimpleNamespace(is_production=lambda: production)
    )


def _shop(db):
    shop = Shop(db)
    shop.producer.phone = "0501234567"  # the business's own WhatsApp
    db.commit()
    return shop


def _order(db, kind):
    status = CASES[kind][0]
    over = (
        {"expires_at": utc_now() + timedelta(hours=30)} if status == "pending" else {}
    )
    order = due_order(db, _shop(db), status, **over)
    for name, qty in (("חלה", 2), ("לחמניות", 1)):
        db.add(
            ProductOrderItem(
                order_id=order.id, name=name, qty=qty, unit_price_agorot=2000
            )
        )
    db.commit()
    db.refresh(order)
    return order


def _any_hour(monkeypatch):
    """The reminder of a change waits for the day; these tests run at night too."""
    monkeypatch.setattr(news, "_DAY_STARTS", time.min)
    monkeypatch.setattr(news, "_DAY_ENDS", time.max)


def _sent(db, monkeypatch, order, kind):
    _any_hour(monkeypatch)
    wire = Wire(monkeypatch)
    owe_now(db, order, kind, "whatsapp")
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    return template


def _closed(db, order, actor, from_status="pending", note=None):
    db.query(ProductOrderEvent).filter_by(
        order_id=order.id, to_status=order.status
    ).delete()
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status=from_status,
            to_status=order.status,
            actor=actor,
            note=note,
        )
    )
    db.commit()


# kind, the order's status → the class that goes out
CASES = {
    "received": ("pending", bt.ProductOrderReceivedV2),
    "confirmed": ("confirmed", bt.ProductOrderConfirmedV2),
    "change_proposed": ("change_proposed", bt.ProductOrderChangeV3),
    "day_before": ("confirmed", bt.ProductOrderTomorrowPickupV1),
    "ready": ("ready", bt.ProductOrderReadyV3),
    "new_order": ("pending", bt.ProductOrderNewV2),
    "business_reminder": ("pending", bt.ProductOrderWaitingV2),
}


@pytest.mark.parametrize("kind", sorted(CASES))
def test_the_text_with_buttons_goes_first(db, monkeypatch, kind):
    expected = CASES[kind][1]
    order = _order(db, kind)
    template = _sent(db, monkeypatch, order, kind)
    assert type(template) is expected
    # Every {{n}} of the body has a value, and the link is on a button only.
    body, *rest = template.to_components()
    values = [p["text"] for p in body["parameters"]]
    assert all(values) and not any("http" in v or "#t=" in v for v in values)
    assert len(rest) == len(bodies.BUTTONS[template.name])
    if "items" in type(template).model_fields:
        assert template.items == "2 × חלה, 1 × לחמניות"


def test_a_custom_request_says_what_was_asked_for_and_no_address(db, monkeypatch):
    order = due_order(
        db,
        _shop(db),
        "pending",
        is_custom=True,
        guests=30,
        expires_at=utc_now() + timedelta(hours=30),
    )
    template = _sent(db, monkeypatch, order, "received")
    assert type(template) is bt.ProductOrderCustomReceivedV3
    assert (template.guests, template.fulfilment) == ("30", "איסוף")


@pytest.mark.parametrize(
    ("live", "channels"), [(True, {"whatsapp", "email"}), (False, {"email"})]
)
def test_a_cancelling_customer_reaches_the_business_by_whatsapp_too(
    db, monkeypatch, live, channels
):
    monkeypatch.setattr(buttons, "ORDER_BUTTONS_LIVE", live)
    order = _order(db, "confirmed")
    outbox.on_status(db, order, "cancelled", "customer", None, from_status="confirmed")
    db.commit()
    rows = db.query(ProductOrderNotification).filter_by(
        order_id=order.id, kind="buyer_cancelled"
    )
    assert {r.channel for r in rows} == channels


def test_the_cancelled_text_goes_to_the_business_with_its_own_page(db, monkeypatch):
    order = _order(db, "confirmed")
    order.customer_name = "נועה https://evil.example"
    db.commit()
    wire = Wire(monkeypatch)
    owe_now(db, order, "buyer_cancelled", "whatsapp")
    outbox.dispatch_due(db)
    ((to, template, _),) = wire.wa
    assert to == "+972501234567"
    assert type(template) is bt.ProductOrderBuyerCancelledV2
    assert template.items == "2 × חלה, 1 × לחמניות"
    assert template.page == "he/producer/dashboard/orders"
    assert template.customer_name == "נועה"


def test_a_buyer_erased_by_us_is_not_told_as_her_own_cancel(db):
    order = _order(db, "confirmed")
    outbox.on_status(db, order, "cancelled", "system", note=outbox.ACCOUNT_DELETED_NOTE)
    db.commit()
    rows = db.query(ProductOrderNotification).filter_by(order_id=order.id)
    assert [(r.kind, r.channel) for r in rows] == [("buyer_cancelled", "email")]


def test_the_button_opens_the_buyers_own_order(db, monkeypatch):
    order = due_order(db, Shop(db), "confirmed")
    template = _sent(db, monkeypatch, order, "confirmed")
    link = f"{settings.frontend_url}/{template.page}"
    assert link == buyer_link(order) and "#t=" in template.page
    assert template.to_components()[-1] == {
        "type": "button",
        "sub_type": "url",
        "index": 0,
        "parameters": [{"type": "text", "text": template.page}],
    }


@pytest.mark.parametrize("kind", sorted(CASES))
def test_a_text_meta_refuses_falls_back_to_todays(db, monkeypatch, kind):
    order = _order(db, kind)
    tried = []

    def meta(to, template, test_cause=False):
        tried.append(template)
        ok = not isinstance(template, bt.OrderButtonTemplate)
        return whatsapp.WhatsAppSendResult(
            outcome="accepted" if ok else "failed",
            ok=ok,
            http_status=200 if ok else 404,
        )

    monkeypatch.setattr(outbox.whatsapp, "send_template_result", meta)
    row = owe_now(db, order, kind, "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row)[0] == "sent"
    assert [isinstance(t, bt.OrderButtonTemplate) for t in tried] == [True, False]


@pytest.mark.parametrize("kind", sorted(CASES))
def test_switched_off_todays_text_goes_out(db, monkeypatch, kind):
    monkeypatch.setattr(buttons, "ORDER_BUTTONS_LIVE", False)
    order = _order(db, kind)
    template = _sent(db, monkeypatch, order, kind)
    assert not isinstance(template, bt.OrderButtonTemplate)


def test_outside_production_no_button_opens_the_live_site(db, monkeypatch):
    _environment(monkeypatch, production=False)
    order = _order(db, "confirmed")
    template = _sent(db, monkeypatch, order, "confirmed")
    assert not isinstance(template, bt.OrderButtonTemplate)
    assert buttons.cancelled_channels() == ("email",)


def test_a_fault_in_the_new_text_still_sends_todays(db, monkeypatch):
    def broken(_ask):
        raise RuntimeError("no such fact")

    monkeypatch.setitem(buttons._WITH_BUTTONS, wt.ProductOrderConfirmedV1, broken)
    order = _order(db, "confirmed")
    template = _sent(db, monkeypatch, order, "confirmed")
    assert isinstance(template, wt.ProductOrderConfirmedV1)


def test_a_custom_request_is_not_offered_approve_or_decline(db, monkeypatch):
    order = due_order(
        db,
        _shop(db),
        "pending",
        is_custom=True,
        guests=12,
        expires_at=utc_now() + timedelta(hours=30),
    )
    template = _sent(db, monkeypatch, order, "business_reminder")
    assert isinstance(template, wt.ProductOrderWaitingV1)


def test_another_phone_of_the_business_gets_the_button_to_the_dashboard(
    db, monkeypatch
):
    wire = Wire(monkeypatch)
    order = _order(db, "new_order")
    phone = add_destination(
        db, SimpleNamespace(producer=order.producer), "whatsapp", STAFF_PHONE
    )
    owe_copy(db, order, phone)
    copies.dispatch_copies_due(db)
    ((_, template, _),) = wire.wa
    assert type(template) is bt.ProductOrderNewV2
    assert template.page == "he/producer/dashboard/orders"


def test_the_reminders_wait_for_their_own_switch(db, monkeypatch):
    monkeypatch.setattr(buttons, "REMINDER_BUTTONS_LIVE", False)
    order = due_order(db, Shop(db), "confirmed")
    assert isinstance(
        _sent(db, monkeypatch, order, "day_before"), wt.ProductOrderTomorrowV4
    )


def test_the_new_reminder_marks_the_order_as_asked(db, monkeypatch):
    order = due_order(db, Shop(db), "confirmed")
    _sent(db, monkeypatch, order, "day_before")
    db.refresh(order)
    assert order.arrival_asked_at is not None


@pytest.mark.parametrize(
    ("timing", "expected"),
    [
        ("advance", bt.ProductOrderConfirmedPrepayV2),
        ("deposit", bt.ProductOrderConfirmedV2),
        (None, bt.ProductOrderConfirmedV2),
    ],
)
def test_only_the_whole_sum_ahead_is_asked_for_ahead(db, monkeypatch, timing, expected):
    shop = Shop(db)
    shop.producer.payment_info = {**ADVANCE, "timing": timing} if timing else None
    db.commit()
    order = due_order(db, shop, "confirmed")
    assert type(_sent(db, monkeypatch, order, "confirmed")) is expected


def _at_a_known_street(db, **over):
    shop = Shop(db)
    place = {"address": "הרצל 12", "city": "רעננה", "location_precision": "exact"}
    db.query(ProducerLocation).filter_by(
        producer_id=shop.producer.id, is_primary=True
    ).update({**place, **over})
    db.commit()
    return shop


def test_a_pickup_with_a_known_street_gets_navigation_and_the_number(db, monkeypatch):
    shop = _at_a_known_street(db)
    order = due_order(db, shop, "ready", pickup_code="0427")
    template = _sent(db, monkeypatch, order, "ready")
    assert type(template) is bt.ProductOrderReadyPickupV1
    assert template.pickup_code == "0427"
    assert template.map_query == quote("הרצל 12, רעננה", safe="")
    navigate, page = template.to_components()[1:]
    assert (navigate["index"], page["index"]) == (0, 1)


@pytest.mark.parametrize(
    ("live", "over", "expected"),
    [
        (True, {}, bt.ProductOrderReadyPickupMapV1),
        (False, {}, bt.ProductOrderReadyPickupV1),
        (True, {"lat": None}, bt.ProductOrderReadyPickupV1),
        # The business hides its street: no map may give it away.
        (True, {"location_precision": "approximate"}, bt.ProductOrderReadyV3),
    ],
)
def test_the_map_shows_only_a_street_the_buyer_may_see(
    db, monkeypatch, live, over, expected
):
    monkeypatch.setattr(buttons, "READY_MAP_LIVE", live)
    shop = _at_a_known_street(db, **{"lat": 32.18, "lng": 34.87, **over})
    order = due_order(db, shop, "ready", pickup_code="0427")
    template = _sent(db, monkeypatch, order, "ready")
    assert type(template) is expected
    header, *rest = template.to_components()
    if expected is not bt.ProductOrderReadyPickupMapV1:
        assert header["type"] == "body"
        return
    assert header["type"] == "header"
    assert header["parameters"] == [
        {
            "type": "location",
            "location": {
                "latitude": "32.18",
                "longitude": "34.87",
                "name": shop.producer.name,
                "address": "הרצל 12, רעננה",
            },
        }
    ]
    body, navigate, _page = rest
    assert len(body["parameters"]) == 6
    assert navigate["parameters"][0]["text"] == quote("הרצל 12, רעננה", safe="")


def test_a_pickup_number_meta_refuses_still_leaves_the_button(db, monkeypatch):
    from app.services import product_order_views

    place = ProducerLocation(address="הרצל 12", location_precision="exact")
    monkeypatch.setattr(product_order_views, "pickup_place_on_map", lambda *_: place)
    order = due_order(db, Shop(db), "ready", pickup_code="0427")
    today = outbox._buyer_template("ready", order, "עסק", "קישור")
    choices = buttons.with_buttons(db, order, order.producer, (today,))
    assert [type(t) for t in choices] == [
        bt.ProductOrderReadyPickupV1,
        bt.ProductOrderReadyV3,
        wt.ProductOrderReadyV1,
    ]


@pytest.mark.parametrize(
    ("status", "actor", "came_from", "reason"),
    [
        ("declined", "business", "pending", "בית העסק לא יכול למלא את ההזמנה"),
        ("cancelled", "business", "confirmed", "בית העסק ביטל את ההזמנה"),
        ("expired", "system", "pending", "בית העסק לא ענה בזמן"),
        (
            "expired",
            "system",
            "change_proposed",
            "לא התקבלה תשובה לשינוי שבית העסק הציע",
        ),
    ],
)
def test_a_closed_order_says_why(db, monkeypatch, status, actor, came_from, reason):
    order = due_order(db, Shop(db), status)
    _closed(db, order, actor, came_from)
    template = _sent(db, monkeypatch, order, "closed")
    assert (template.reason, template.payment) == (reason, buttons.NOT_CHARGED)
    # An order nobody approved was not «cancelled» (Sapir 30/12/2026).
    never_approved = status != "cancelled" and came_from == "pending"
    assert ("declined" in template.name) is never_approved


def test_a_custom_request_closed_unanswered_names_the_price(db, monkeypatch):
    order = due_order(db, Shop(db), "expired", is_custom=True, guests=12)
    _closed(db, order, "system", "change_proposed")
    template = _sent(db, monkeypatch, order, "closed")
    assert template.reason == "לא התקבלה תשובה על המחיר שבית העסק הציע"


def test_the_business_own_words_are_added(db, monkeypatch):
    order = due_order(db, Shop(db), "declined")
    _closed(db, order, "business", note="נגמר הקמח")
    template = _sent(db, monkeypatch, order, "closed")
    assert template.reason.endswith("בית העסק כתב: נגמר הקמח")


def test_an_order_that_was_confirmed_never_says_not_charged(db, monkeypatch):
    order = due_order(db, Shop(db), "cancelled", confirmed_at=utc_now())
    _closed(db, order, "business", "confirmed")
    template = _sent(db, monkeypatch, order, "closed")
    assert template.payment.startswith("אם כבר שילמתם")
    assert not template.payment.endswith(".")  # the text has its own full stop


def test_a_shop_taken_off_the_site_gets_no_made_up_reason(db, monkeypatch):
    order = due_order(db, Shop(db), "cancelled")
    _closed(db, order, "system", "pending")
    assert isinstance(_sent(db, monkeypatch, order, "closed"), wt.ProductOrderClosedV1)


def test_an_english_buyer_keeps_the_english_text(db, monkeypatch):
    order = due_order(db, Shop(db), "confirmed", buyer_locale="en")
    template = _sent(db, monkeypatch, order, "confirmed")
    assert template.send_language == "en"


def test_the_dashboard_shows_the_text_that_is_sent(db):
    shop = Shop(db)
    texts = {m["kind"]: m["text"] for m in preview.customer_messages(db, shop.producer)}
    assert texts["confirmed"].startswith("ההזמנה אושרה\n")
    assert "מה הזמנתם: 2 × חלה" in texts["confirmed"]
    assert texts["confirmed"].endswith("[לפרטי ההזמנה]")
    assert "[לא מסתדר לי]\n[לפרטי ההזמנה]" in texts["day_before"]
    assert preview.SAMPLE_PICKUP_CODE in texts["day_of"]
    assert "בית העסק ביטל את ההזמנה" in texts["closed"]


def test_the_dashboard_shows_the_text_for_a_business_paid_ahead(db):
    shop = Shop(db)
    shop.producer.payment_info = ADVANCE
    db.commit()
    texts = {m["kind"]: m["text"] for m in preview.customer_messages(db, shop.producer)}
    assert texts["confirmed"].endswith("[לתשלום ולפרטי ההזמנה]")


@pytest.mark.parametrize(
    "usual", sorted(buttons._WITH_BUTTONS, key=lambda c: c.name), ids=lambda c: c.name
)
def test_each_of_todays_texts_has_every_fact_its_new_one_needs(db, usual):
    """Also the ones no case above sends: parcels, auto-approved, custom."""
    order = due_order(db, _shop(db), "declined", pickup_code="0427")
    _closed(db, order, "business")
    first = usual(**{f: f"{settings.frontend_url}/{f}" for f in usual.model_fields})
    newer, *rest = buttons.with_buttons(db, order, order.producer, (first,))
    assert isinstance(newer, bt.OrderButtonTemplate) and rest == [first]
    assert newer.page == "link"
    # The same message, not a neighbour's: only the version in the name moves.
    old, new = (t.name.rsplit("_v", 1)[0] for t in (first, newer))
    assert new == {"product_order_tomorrow": "product_order_tomorrow_pickup"}.get(
        old if usual is wt.ProductOrderTomorrowV4 else "", old
    )


def test_every_new_text_is_reachable():
    """A class no order message leads to is a text Meta approved for nothing."""
    names = set(bodies.BODIES)
    assert names == set(bodies.HEADERS) == set(bodies.BUTTONS)
    classes = {
        c.name for c in vars(bt).values() if isinstance(c, type) and hasattr(c, "name")
    }
    assert classes == names
    # …and each class is named by the code that chooses.
    source = inspect.getsource(buttons)
    unused = [
        k
        for k, c in vars(bt).items()
        if isinstance(c, type) and hasattr(c, "name") and f"bt.{k}" not in source
    ]
    assert unused == []


# --- the reminder of a change nobody answered ----------------------------------


def _reminder(db, order):
    return (
        db.query(ProductOrderNotification)
        .filter_by(order_id=order.id, kind="change_waiting")
        .one_or_none()
    )


@pytest.mark.parametrize("live", [True, False])
def test_a_proposed_change_owes_one_reminder_once_buttons_are_on(db, monkeypatch, live):
    monkeypatch.setattr(buttons, "ORDER_BUTTONS_LIVE", live)
    order = _order(db, "change_proposed")
    before = utc_now()
    outbox.on_status(db, order, "change_proposed", "business", None)
    db.commit()
    row = _reminder(db, order)
    assert (row is not None) is live
    if live:  # hours later, not together with the first message
        due = change_reminder_at(before)
        assert due <= row.send_after <= change_reminder_at(utc_now())


def test_the_reminder_names_the_time_and_opens_the_order(db, monkeypatch):
    order = _order(db, "change_proposed")
    order.expires_at = datetime(2030, 1, 8, 16, 5, tzinfo=UTC)
    db.commit()
    template = _sent(db, monkeypatch, order, "change_waiting")
    assert type(template) is bt.ProductOrderChangeWaitingV2
    assert template.deadline == "יום שלישי 8.1 בשעה 18:05"
    assert f"{settings.frontend_url}/{template.page}" == buyer_link(order)


@pytest.mark.parametrize(
    ("status", "left", "reached"),
    [
        ("change_proposed", timedelta(hours=2), True),
        ("change_proposed", timedelta(minutes=20), False),  # no time to act on it
        ("confirmed", timedelta(hours=2), False),  # she answered
    ],
)
def test_the_reminder_goes_only_while_there_is_something_to_answer(
    db, monkeypatch, status, left, reached
):
    _any_hour(monkeypatch)
    wire = Wire(monkeypatch)
    order = due_order(db, _shop(db), status, expires_at=utc_now() + left)
    owe_now(db, order, "change_waiting", "whatsapp")
    outbox.dispatch_due(db)
    assert bool(wire.wa) is reached


@pytest.mark.parametrize(
    ("proposed", "reminded"),
    [
        ((7, 10), (7, 14)),
        ((7, 16, 59), (7, 20, 59)),
        ((7, 17), (8, 8)),  # 21:00 is night already
        ((7, 22), (8, 8)),  # 2:00 at night
        ((8, 3), (8, 8)),  # 7:00
    ],
)
def test_no_reminder_wakes_a_buyer_at_night(proposed, reminded):
    at = datetime(2030, 1, *proposed, tzinfo=ISRAEL_TZ)
    due = datetime(2030, 1, *reminded, tzinfo=ISRAEL_TZ)
    assert change_reminder_at(at) == due


def test_a_reminder_that_comes_due_at_night_waits_for_the_morning(db, monkeypatch):
    """After a retry, or the end of Shabbat at a business that rests."""
    wire = Wire(monkeypatch)
    night = datetime(2030, 1, 7, 22, tzinfo=ISRAEL_TZ)
    order = due_order(
        db, _shop(db), "change_proposed", expires_at=night + timedelta(hours=20)
    )
    row = owe_now(db, order, "change_waiting", "whatsapp")
    row.send_after = night
    db.commit()
    outbox.dispatch_due(db, night)
    assert wire.wa == []
    morning = datetime(2030, 1, 8, 8, tzinfo=ISRAEL_TZ)
    assert (_reminder(db, order).send_after, row.attempts) == (morning, 0)
    outbox.dispatch_due(db, morning)
    assert len(wire.wa) == 1


def test_turning_the_buttons_off_stops_a_reminder_that_waits(db, monkeypatch):
    _any_hour(monkeypatch)
    wire = Wire(monkeypatch)
    order = _order(db, "change_proposed")
    row = owe_now(db, order, "change_waiting", "whatsapp")
    monkeypatch.setattr(buttons, "ORDER_BUTTONS_LIVE", False)
    outbox.dispatch_due(db)
    assert wire.wa == [] and outcome_of(db, row)[:2] == ("skipped", "not_relevant")


def test_going_back_a_version_closes_the_reminders_that_wait(db):
    """A row the older version cannot save would hold back every message after it."""
    order = _order(db, "change_proposed")
    row = owe_now(db, order, "change_waiting", "whatsapp")
    spec = importlib.util.spec_from_file_location("change_waiting", MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    row_id = row.id
    db.commit()  # no lock left on the table the migration alters
    with engine.connect() as conn, conn.begin() as both:
        with Operations.context(MigrationContext.configure(conn)):
            migration.downgrade()
        kept = conn.execute(
            text("SELECT outcome FROM product_order_notifications WHERE id = :id"),
            {"id": row_id},
        ).scalar_one()
        both.rollback()
    assert kept == "skipped"


def test_a_reminder_meta_refuses_becomes_the_email_about_the_change(db, monkeypatch):
    _any_hour(monkeypatch)
    buyer = make_user(db, email="waiting@example.com")
    buyer.email_verified = True
    order = due_order(
        db,
        _shop(db),
        "change_proposed",
        user_id=buyer.id,
        expires_at=utc_now() + timedelta(hours=9),
    )
    monkeypatch.setattr(
        outbox.whatsapp,
        "send_template_result",
        lambda *_a, **_k: whatsapp.WhatsAppSendResult(
            outcome="failed", ok=False, http_status=404
        ),
    )
    owe_now(db, order, "change_waiting", "whatsapp")
    outbox.dispatch_due(db)
    rows = db.query(ProductOrderNotification).filter_by(order_id=order.id)
    assert {r.kind for r in rows} == {"change_waiting", "change_email"}
