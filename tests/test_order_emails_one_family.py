"""
Module:   test_order_emails_one_family
Purpose:  Every order email follows the same rules, not only the ones seen on
          24/12/2026: one button text for one order, hours that read start to
          end, the seller and the item photos wherever the items are listed,
          and the delivery address on a delivery.
Touches:  the test database, through the real outbox (the send is replaced).
Related:  backend/app/services/product_order_outbox.py, product_order_copy.py
History:  MEH-4467 (creation)
"""

import re
from datetime import timedelta

import pytest

from app import pricing
from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.services.product_order_customer_messages import customer_messages
from app.services.cart_reminder import Reminder, render_reminder
from app.services.email_layout import INLINE_URL_LABEL, text_to_html
from app.utils.clock import utc_now
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, owe_now

@pytest.fixture(autouse=True)
def _all_on(order_messages_on):  # noqa: F811
    """Also the messages whose switch is off (MEH-4467): their texts hold too."""


# Every email of one order, with the status it goes out in. `review_request`
# is left out: it opens the review page, not the order.
BUYER = {
    "received": "pending",
    "confirmed": "confirmed",
    "ready_email": "ready",
    "closed_email": "declined",
    "change_email": "change_proposed",
    "no_show_email": "no_show",
    "late_email": "confirmed",
    "items_removed": "confirmed",
    "edited_email": "confirmed",
    "answered_email": "confirmed",
    "shipped": "handed",
}
BUSINESS = {
    "new_order": "pending",
    "business_reminder": "pending",
    "buyer_cancelled": "cancelled",
    "buyer_cant_come": "confirmed",
    "buyer_thanks": "handed",
    "change_asked": "confirmed",
    "change_accepted": "confirmed",
    "change_unanswered": "expired",
    "expired": "expired",
}
WITH_ITEMS = ("new_order", "received", "confirmed", "ready_email")
DETAILS = "לפרטי ההזמנה"
APPROVE = "לאישור או לדחייה"
# A change that waits for the buyer: the button opens the change, not only the order.
CHANGE = "לצפייה בשינוי"


def test_no_order_email_is_missing_from_the_lists():
    known = {"review_request", *BUYER, *BUSINESS}
    assert {
        k for k, row in outbox.KINDS.items() if row.to_business or row.buyer_email
    } == known


def _send(db, monkeypatch, kind, **over):
    sent = []
    # MEH-3180: the «לא הגיע» email is closed until the site owner opens it.
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", True)

    def fake_mail(to, subject, body, html=None, **kwargs):
        sent.append((subject, body, html))
        return "sent"

    monkeypatch.setattr(outbox.email_service, "send_email_result", fake_mail)
    buyer = make_user(db, email="family@example.com")
    status = {**BUYER, **BUSINESS}[kind]
    if status in ("pending", "change_proposed"):
        over.setdefault("expires_at", utc_now() + timedelta(hours=5))
    if kind == "buyer_thanks":  # MEH-4867: not sent once the thank-you is erased
        over.setdefault("thanked_at", utc_now())
    if kind == "buyer_cant_come":
        over["arrival_cant_at"] = utc_now()  # taken back: not sent (MEH-4467)
    if kind == "change_asked":  # MEH-4467: no request waits, no email
        over.setdefault("change_asked_at", utc_now())
        over.setdefault("asked_address", "הרצל 5")
    if kind == "answered_email":
        over.setdefault("change_answer", "accepted")
    order = due_order(db, Shop(db), status, user_id=buyer.id, **over)
    if kind == "items_removed":  # none left off: nothing to tell (MEH-4467)
        order.removed_items = [
            {"name": "פיתה", "variant_name": None, "qty": 1, "price_unit": "unit"}
        ]
    if kind == "late_email":  # MEH-4035: an hour later than it was
        order.late_from_start = order.slot_start
        order.handover_start = order.slot_start + timedelta(hours=1)
        order.handover_end = order.slot_end + timedelta(hours=1)
    db.add(
        ProductOrderItem(
            order_id=order.id, name="חלה מחמצת", qty=2, unit_price_agorot=2800
        )
    )
    db.commit()
    db.refresh(order)
    owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    ((subject, body, html),) = sent
    return order, body, html or text_to_html(subject, body)


def _links(html):
    return [
        re.sub(r"<[^>]+>|&\w+;|\u200c|\s+", " ", words).strip()
        for words in re.findall(r"<a href=\"[^\"]*/order[^>]*>(.*?)</a>", html, re.S)
    ]


@pytest.mark.parametrize("kind", [*BUYER, *BUSINESS])
def test_one_button_text_and_hours_that_read_start_to_end(db, monkeypatch, kind):
    _, _, html = _send(db, monkeypatch, kind)
    asks = {"new_order": APPROVE, "business_reminder": APPROVE, "change_email": CHANGE}
    assert _links(html) == [asks.get(kind, DETAILS)]
    assert f">{INLINE_URL_LABEL}<" not in html
    bare = re.sub(r'<span dir="ltr"[^>]*>[^<]*</span>', "", html)
    assert not re.search(r"\d:\d\d–\d", bare)


@pytest.mark.parametrize("kind", list(BUSINESS))
def test_the_business_reads_whose_order_it_is(db, monkeypatch, kind):
    order, body, _ = _send(db, monkeypatch, kind)
    assert order.customer_name in body


@pytest.mark.parametrize("kind", WITH_ITEMS)
def test_an_item_shows_its_photo_and_its_quantity_stays_with_it(db, monkeypatch, kind):
    photo = "https://res.cloudinary.com/demo/image/upload/challah.jpg"
    monkeypatch.setattr(outbox, "_item_images", lambda order: [photo])
    _, _, html = _send(db, monkeypatch, kind)
    assert f'src="{photo}"' in html
    assert "2\u00a0×\u00a0חלה מחמצת" in html


@pytest.mark.parametrize("kind", ["received", "confirmed", "ready_email"])
def test_the_buyer_reads_who_sells_and_where_it_will_be_brought(db, monkeypatch, kind):
    _, body, _ = _send(
        db,
        monkeypatch,
        kind,
        fulfilment="delivery",
        delivery_city="חיפה",
        delivery_address="הרצל 1",
    )
    # MEH-4467: the seller is named once there is a deal, not when it is sent.
    named = kind != "received"
    assert ("\nהמוכר: " in body) is named and ("512345679" in body) is named
    assert "\nכתובת למשלוח: הרצל 1, חיפה\n" in body


def test_the_basket_reminder_keeps_a_quantity_with_its_product():
    lines = [("a", "2 × חלה מחמצת", 2), ("b", "1 × עוגיות", 1)]
    plain, html = render_reminder(
        Reminder("מאפייה", lines, "https://x.example", "https://x.example/s")
    )
    assert "2 × חלה מחמצת, 1 × עוגיות" in plain
    assert "2\u00a0×\u00a0חלה מחמצת, 1\u00a0×\u00a0עוגיות" in html


def test_the_owner_page_that_shows_the_email_reads_the_hours_in_order(db):
    [first] = [
        row
        for row in customer_messages(db, Shop(db).producer)
        if (row["kind"], row["channel"]) == ("received", "email")
    ]
    assert "10:00\u200e–\u200e12:00" in first["text"]
