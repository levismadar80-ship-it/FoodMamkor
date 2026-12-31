"""MEH-4008 — the seller's name and business number reach the buyer after the
order, not only before it (Consumer Protection Law §14ג: a written record).

* A buyer with an account gets a confirmation email that names the seller and
  her number. A guest has no email address, so she is owed none.
* The buyer's order page (the link in the WhatsApp confirmation) carries the
  number, so the WhatsApp channel reaches it too: the approved WhatsApp
  template's text cannot change without a new Meta approval.
"""

import json
from datetime import timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from app.models.product_orders import ProducerOrderSettings, ProductOrderNotification
from app.services import product_order_copy, product_order_copy_en
from app.services import product_order_outbox as outbox
from app.services import product_order_views as views
from app.services.product_order_actions import buyer_can_cancel, cancel_until, cutoff_hours
from app.models.utc_datetime import as_utc
from app.services.product_order_state import Actor, apply_transition
from app.services.product_order_views import buyer_view
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import (
    Wire,
    due_order,
    outcome_of,
    owe_now,
    owed,
)

BUSINESS = Actor("business")
CONFIRMED_EMAIL = ("confirmed", "email")


def _confirm(db, shop, buyer):
    order = due_order(db, shop, "pending", user_id=buyer.id if buyer else None)
    apply_transition(db, order, "confirmed", BUSINESS)
    db.commit()
    return order


def test_confirming_an_account_buyers_order_owes_her_an_email(db):
    shop = Shop(db)
    order = _confirm(db, shop, make_user(db, email="buyer-4008@example.com"))
    assert CONFIRMED_EMAIL in owed(db, order.id)
    assert ("confirmed", "whatsapp") in owed(db, order.id)


def test_a_guest_buyer_is_owed_no_confirmation_email(db):
    shop = Shop(db)
    order = _confirm(db, shop, None)
    assert CONFIRMED_EMAIL not in owed(db, order.id)
    assert ("confirmed", "whatsapp") in owed(db, order.id)


def test_the_confirmation_email_names_the_seller_and_her_number(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="reader-4008@example.com")
    row = owe_now(
        db, due_order(db, shop, "confirmed", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    to, subject, body, _ = wire.mail[0]
    assert to == "reader-4008@example.com"
    assert shop.producer.name in subject
    assert f"המוכר: {shop.producer.name}" in body
    assert "מס׳ עוסק 512345678" in body
    assert "מהמקור לא המוכרת ולא צד לעסקה" in body
    assert "/he/order/" in body  # the order page, token in the fragment
    # MEH-4467: and how to cancel, in writing, before who sells (s.14ג(ב)(3)).
    assert f"{product_order_copy.RETURN_TERMS}המוכר:" in body


def test_the_return_terms_are_the_order_pages_own_words():
    """MEH-4467: one text for one right: the email, the page and /help/cancel."""
    messages = Path(__file__).parents[1] / "frontend" / "messages"
    for lang, words in (("he", product_order_copy), ("en", product_order_copy_en)):
        catalog = json.loads((messages / f"{lang}.json").read_text(encoding="utf-8"))
        line = catalog["order_status"]["return_terms"]
        assert words.RETURN_TERMS == f"{line}\n"
        assert ":" not in line  # the email frame would draw it as a table row


def test_an_unverified_address_gets_no_confirmation_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="maybe-not-hers@example.com")
    buyer.email_verified = False
    db.commit()
    row = owe_now(
        db, due_order(db, shop, "confirmed", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.mail == []


def test_a_confirmation_email_for_an_order_closed_since_is_dropped(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="closed-4008@example.com")
    row = owe_now(
        db, due_order(db, shop, "cancelled", user_id=buyer.id), *CONFIRMED_EMAIL
    )
    outbox.dispatch_due(db)
    fresh = db.get(ProductOrderNotification, row.id)
    assert fresh.outcome != "sent"
    assert wire.mail == []


def test_the_buyers_order_page_carries_the_number(db):
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    view = buyer_view(db, order)
    assert view["seller_id_number"] == "512345678"
    # MEH-4467: only an address the owner typed for these details, never the shop's.
    shop.producer.address = "סמטת הבית הפרטי 3"
    db.commit()
    assert buyer_view(db, order)["seller_address"] is None
    db.get(ProducerOrderSettings, shop.producer.id).seller_address = "הרצל 5"
    db.commit()
    view = buyer_view(db, order)
    assert view["seller_address"] == "הרצל 5"
    assert view["seller_city"] == shop.producer.city


def test_a_business_with_no_number_shows_none_on_the_order_page(db):
    shop = Shop(db)
    settings = (
        db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).one()
    )
    settings.business_id_number = None
    db.commit()
    order = due_order(db, shop, "confirmed")
    assert buyer_view(db, order)["seller_id_number"] is None


# MEH-4467: the cancel deadline is said again after sending.
def test_the_confirmation_email_and_page_say_until_when_to_cancel(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = make_user(db, email="until-4467@example.com")
    order = due_order(db, shop, "confirmed", user_id=buyer.id)
    owe_now(db, order, *CONFIRMED_EMAIL)
    outbox.dispatch_due(db)
    view = buyer_view(db, order)
    until = as_utc(view["cancel_until"]).astimezone(ZoneInfo("Asia/Jerusalem"))
    line = next(l for l in wire.mail[0][2].splitlines() if "אפשר לבטל עד " in l)
    assert f"{until:%H:%M}" in line
    assert view["cancel_until"] is not None
    assert view["cancel_until"] <= order.slot_start


def test_the_button_and_its_deadline_read_the_clock_once(db, monkeypatch):
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    deadline = buyer_view(db, order)["cancel_until"]
    # A clock that crosses the deadline between two reads.
    ticks = iter([deadline, deadline + timedelta(seconds=1)])
    monkeypatch.setattr(views, "utc_now", lambda: next(ticks, deadline))
    view = buyer_view(db, order)
    assert view["can_cancel"] is (view["cancel_until"] is not None)
    for late, open_ in ((-1, True), (0, True), (1, False)):
        now = deadline + timedelta(seconds=late)
        cutoff = cutoff_hours(db, order)
        assert buyer_can_cancel(order, cutoff, now) is open_
        assert (cancel_until(order, cutoff, now) is not None) is open_
    db.rollback()


def test_no_deadline_once_packed_or_past(db):
    shop = Shop(db)
    order = due_order(db, shop, "confirmed")
    start = order.slot_start
    assert cancel_until(order, 2, start - timedelta(hours=3)) == start - timedelta(hours=2)
    assert cancel_until(order, 2, start - timedelta(hours=1)) is None
    order.status = "ready"
    assert cancel_until(order, 2, start - timedelta(hours=3)) is None
    order.status = "change_proposed"
    order.proposed_slot_start = start + timedelta(days=1)
    assert cancel_until(order, 2, start) == start + timedelta(hours=22)
    order.time_coordinated, order.handover_start = True, None
    assert cancel_until(order, 2, start) is None
    # The agreed hour on the proposed day wins over that day's start.
    order.handover_start = start + timedelta(days=1, hours=9)
    assert cancel_until(order, 2, start) == start + timedelta(days=1, hours=7)
    db.rollback()
