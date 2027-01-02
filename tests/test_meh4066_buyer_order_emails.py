"""
Module:   test_meh4066_buyer_order_emails
Purpose:  A buyer with an account hears about her order by email at every step
          the big sites tell her about: when she sends it (`received`), when
          it is confirmed (with what she ordered), and when it closes without
          being handed over (`closed_email`). A guest has no address on file
          and is owed none of them: she hears by WhatsApp (MEH-4467 for
          `received`).
Related:  backend/app/services/product_order_outbox.py (on_status, _compose),
          backend/app/services/product_order_customer_messages.py
History:  MEH-4066 (creation)
"""

import pytest
import re

from app.models.product_orders import ProductOrderItem
from app.services import product_order_outbox as outbox
from app.config import settings
from app.services.email_layout import text_to_html
from app.services.product_order_actions import DELISTED_ORDER_NOTE
from app.services.product_order_customer_messages import customer_messages
from app.services.product_order_state import Actor, apply_transition, record_created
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
CUSTOMER = Actor("customer")
SYSTEM = Actor("system")


def _items(db, order, *lines):
    for name, qty, variant in lines:
        db.add(
            ProductOrderItem(
                order_id=order.id,
                name=name,
                qty=qty,
                unit_price_agorot=2800,
                variant_name=variant,
            )
        )
    db.commit()
    db.refresh(order)
    return order


def _buyer(db, email):
    return make_user(db, email=email)


def _born(db, shop, buyer):
    order = due_order(db, shop, "pending", user_id=buyer.id if buyer else None)
    record_created(db, order, CUSTOMER)
    db.commit()
    return order


# --- received -----------------------------------------------------------------


def test_sending_an_order_owes_an_account_buyer_a_received_email(db):
    order = _born(db, Shop(db), _buyer(db, "sent-4066@example.com"))
    assert ("received", "email") in owed(db, order.id)


def test_a_guest_hears_her_order_went_out_by_whatsapp_not_by_email(db):
    order = _born(db, Shop(db), None)
    assert ("received", "email") not in owed(db, order.id)
    assert ("received", "whatsapp") in owed(db, order.id)
    assert ("new_order", "whatsapp") in owed(db, order.id)  # the business still hears


def test_the_received_email_says_what_was_ordered_and_links_the_order(db, monkeypatch):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    buyer = _buyer(db, "items-4066@example.com")
    order = _items(
        db,
        due_order(db, shop, "pending", user_id=buyer.id),
        ("חלה", 2, None),
        ("עוגיות קראנץ׳", 1, "קופסה של 12"),
    )
    row = owe_now(db, order, "received", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    to, subject, body, _ = wire.mail[0]
    assert to == "items-4066@example.com"
    assert subject == f"ההזמנה נשלחה אל {shop.producer.name}"
    assert body.startswith(f"ההזמנה שלכם נשלחה אל {shop.producer.name} ומחכה לאישור.")
    assert re.search(
        r"מה הזמנתם:\n2 × חלה · [\d.]+ ₪\n1 × עוגיות קראנץ׳ · קופסה של 12 · [\d.]+ ₪\n",
        body,
    )
    # The time is still a request until the business answers (preview lane).
    assert "מחכה לאישור. נעדכן אתכם כשתהיה תשובה.\nתאריך: יום " in body
    assert "\nלתשלום: 56 ₪\nהתשלום נעשה ישירות מול בית העסק, לא דרך האתר.\n" in body
    # On its own line, so the email frame turns it into a button.
    assert "\nלפרטי ההזמנה: http" in body and "/he/order/" in body
    # The seller's number comes once, with «אושרה» (Sapir 28/12/2026).
    assert "512345679" not in body and "המוכר:" not in body
    assert body.endswith("מהמקור לא המוכרת ולא צד לעסקה.")


def test_a_received_email_for_an_order_answered_since_is_dropped(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "fast-4066@example.com")
    order = due_order(db, Shop(db), "confirmed", user_id=buyer.id)
    row = owe_now(db, order, "received", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.mail == []


def test_an_unverified_address_gets_no_received_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "unverified-4066@example.com")
    buyer.email_verified = False
    db.commit()
    order = due_order(db, Shop(db), "pending", user_id=buyer.id)
    row = owe_now(db, order, "received", "email")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "no_address", 0)
    assert wire.mail == []


# --- received, by WhatsApp: a buyer with no proven address (MEH-4467) --------


def test_an_account_with_an_unproven_address_hears_by_whatsapp_instead(db):
    buyer = _buyer(db, "unproven-4467@example.com")
    buyer.email_verified = False
    db.commit()
    order = _born(db, Shop(db), buyer)
    assert ("received", "whatsapp") in owed(db, order.id)
    assert ("received", "email") not in owed(db, order.id)


@pytest.mark.parametrize(
    ("custom", "template"),
    [
        (False, "product_order_received_v1"),
        (True, "product_order_custom_received_v1"),
    ],
)
def test_the_received_whatsapp_carries_the_business_and_the_link(
    db, monkeypatch, custom, template
):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(
        db, shop, "pending", is_custom=custom, guests=10 if custom else None
    )
    row = owe_now(db, order, "received", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("sent", None, 0)
    to, sent, _ = wire.wa[0]
    assert (to, sent.name) == (f"+{order.customer_phone}", template)
    assert sent.business_name == shop.producer.name
    assert f"/he/order/{order.id}#t=" in sent.link
    assert wire.mail == []


def test_an_order_confirmed_at_once_sends_only_the_confirmation(db, monkeypatch):
    wire = Wire(monkeypatch)
    order = due_order(db, Shop(db), "confirmed")
    row = owe_now(db, order, "received", "whatsapp")
    outbox.dispatch_due(db)
    assert outcome_of(db, row) == ("skipped", "not_relevant", 0)
    assert wire.wa == []


# --- confirmed: the items -----------------------------------------------------


def test_the_confirmation_email_lists_each_item(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "confirm-items-4066@example.com")
    order = _items(
        db, due_order(db, Shop(db), "confirmed", user_id=buyer.id), ("חלה", 2, None)
    )
    owe_now(db, order, "confirmed", "email")
    outbox.dispatch_due(db)
    body = wire.mail[0][2]
    assert "מה הזמנתם:\n2 × חלה · " in body  # + the line price (13/12)
    assert "המוכר:" in body  # MEH-4008's seller line is still there


def test_an_order_with_no_lines_gets_no_empty_items_heading(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "no-lines-4066@example.com")
    order = due_order(db, Shop(db), "confirmed", user_id=buyer.id)
    owe_now(db, order, "confirmed", "email")
    outbox.dispatch_due(db)
    assert "מה הזמנתם" not in wire.mail[0][2]


# --- closed -------------------------------------------------------------------


def test_a_declined_order_owes_an_account_buyer_only_the_whatsapp(db):
    """MEH-4345 (Sapir 06/12): WhatsApp only; the email is a fallback."""
    buyer = _buyer(db, "declined-4066@example.com")
    order = due_order(db, Shop(db), "pending", user_id=buyer.id)
    apply_transition(db, order, "declined", BUSINESS, "אין מלאי")
    db.commit()
    assert ("closed_email", "email") not in owed(db, order.id)
    assert ("closed", "whatsapp") in owed(db, order.id)


def test_a_guests_declined_order_owes_only_the_whatsapp(db):
    order = due_order(db, Shop(db), "pending")
    apply_transition(db, order, "declined", BUSINESS)
    db.commit()
    assert ("closed_email", "email") not in owed(db, order.id)
    assert ("closed", "whatsapp") in owed(db, order.id)


@pytest.mark.parametrize("account", [True, False])
def test_her_own_cancel_owes_the_email_to_an_account_only(db, account):
    buyer = _buyer(db, f"own-cancel-{account}-4066@example.com")
    order = due_order(db, Shop(db), "pending", user_id=buyer.id if account else None)
    apply_transition(db, order, "cancelled", CUSTOMER)
    db.commit()
    rows = owed(db, order.id)
    assert (("closed_email", "email") in rows) is account
    assert ("closed", "whatsapp") not in rows  # one message, not two


def _closed_mail(  # noqa: PLR0913 — one closing, spelled out
    db,
    monkeypatch,
    status,
    note=None,
    email="closed-4066@example.com",
    start=None,
    actor=None,
    payment_info=None,
    item=None,
    **over,
):
    # MEH-4345: the email goes out only when the WhatsApp cannot reach her.
    wire = Wire(monkeypatch, wa_outcome=outbox.whatsapp.OUTCOME_OPTED_OUT)
    shop = Shop(db)
    buyer = _buyer(db, email)
    # The business declines a pending order and cancels a confirmed one.
    start = start or ("confirmed" if status == "cancelled" else "pending")
    shop.producer.payment_info = payment_info
    # stored_order writes the status alone; the real move stamps the time.
    agreed = {"confirmed_at": outbox.utc_now()} if start == "confirmed" else {}
    order = due_order(db, shop, start, user_id=buyer.id, **agreed, **over)
    if item is not None:
        line = {"name": "חלה", "qty": 1, "unit_price_agorot": 2800, **item}
        if line.pop("sold", False):
            line["product_id"] = shop.bread.id
        db.add(ProductOrderItem(order_id=order.id, **line))
        db.commit()
    actor = actor or (SYSTEM if status == "expired" else BUSINESS)
    apply_transition(db, order, status, actor, note)
    db.commit()
    rows = db.query(outbox.ProductOrderNotification).filter_by(order_id=order.id).all()
    for r in rows:
        r.send_after = outbox.utc_now() - outbox.timedelta(minutes=1)
    db.commit()
    outbox.dispatch_due(db)
    (mail,) = [m for m in wire.mail if m[0] == email]
    return shop.producer.name, mail


def test_the_declined_email_says_the_business_cannot_fill_it_and_why(db, monkeypatch):
    name, (_, subject, body, _) = _closed_mail(
        db, monkeypatch, "declined", "נגמר המלאי"
    )
    assert subject == f"ההזמנה מ{name} לא אושרה"
    assert body.startswith("בית העסק לא יכול למלא את ההזמנה שלכם ליום ")
    assert "לא חויבתם." in body
    assert "\nבית העסק כתב: נגמר המלאי\n" in body
    assert "\nלפרטי ההזמנה: http" in body


@pytest.mark.parametrize(
    ("status", "start", "offered"),
    [
        ("declined", None, True),
        ("expired", None, True),
        ("expired", "change_proposed", False),  # she was the one asked to answer
        ("cancelled", None, False),
    ],
)
def test_other_businesses_are_offered_when_this_one_did_not_take_the_order(
    db, monkeypatch, status, start, offered
):
    _name, (_, _s, body, _) = _closed_mail(db, monkeypatch, status, start=start)
    line = f"\nלבתי עסק אחרים: {settings.frontend_url}/he/producers"
    assert (line in body) is offered


def test_the_cancelled_email_says_the_business_cancelled(db, monkeypatch):
    name, (_, subject, body, _) = _closed_mail(db, monkeypatch, "cancelled")
    assert subject == f"ההזמנה מ{name} בוטלה"
    assert body.startswith("בית העסק ביטל את ההזמנה שלכם ליום ")
    assert "בית העסק כתב" not in body  # no note written, no empty line for one


@pytest.mark.parametrize("start", ["pending", "confirmed"])
def test_her_own_cancel_email_says_she_cancelled_and_whom_to_ask(
    db, monkeypatch, start
):
    name, (_, subject, body, _) = _closed_mail(
        db, monkeypatch, "cancelled", start=start, actor=CUSTOMER, payment_info=PREPAY
    )
    assert subject == f"ההזמנה מ{name} בוטלה"
    assert body.startswith(f"ביטלתם את ההזמנה מ{name} ליום ")
    assert "ביטל את" not in body and "חויבתם" not in body
    # Nothing was payable before the business said yes.
    refund = f"\nאם כבר שילמתם, הכסף עבר ישירות אל {name}. פנו אליהם לגבי ההחזר.\n"
    assert (refund in body) is (start == "confirmed")
    assert "\nלפרטי ההזמנה: http" in body


AGAIN = "\nרוצים מועד אחר? אפשר להזמין שוב מעמוד ההזמנה.\n"


@pytest.mark.parametrize(
    ("actor", "item", "offered"),
    [
        (CUSTOMER, {"sold": True}, True),
        (CUSTOMER, {}, False),  # the product was deleted: the page has no button
        (CUSTOMER, {"sold": True, "variant_name": "גדול"}, False),  # its size was
        (BUSINESS, {"sold": True}, False),
    ],
)
def test_ordering_again_is_offered_only_when_the_order_page_offers_it(
    db, monkeypatch, actor, item, offered
):
    _name, (_, _s, body, _) = _closed_mail(
        db, monkeypatch, "cancelled", actor=actor, item=item
    )
    assert (AGAIN in body) is offered


PREPAY = {
    "methods": ["bit"],
    "timing": "advance",
    "note": None,
    "link": "https://www.bitpay.co.il/app/me/ABCDEF",
}


def test_a_confirmed_order_that_was_cancelled_claims_nothing_about_money(
    db, monkeypatch
):
    # No link and no mark: the site can't know whether she paid the business.
    _name, (_, _s, body, _) = _closed_mail(db, monkeypatch, "cancelled")
    assert "חויבתם" not in body and "לגבי ההחזר" not in body


def test_a_cancelled_order_she_may_have_prepaid_says_whom_to_ask(db, monkeypatch):
    name, (_, _s, body, _) = _closed_mail(
        db, monkeypatch, "cancelled", payment_info=PREPAY
    )
    assert "לא חויבתם" not in body
    assert (
        f"\nאם כבר שילמתם, הכסף עבר ישירות אל {name}. פנו אליהם לגבי ההחזר.\n" in body
    )


@pytest.mark.parametrize("timing", ["advance", "deposit"])
def test_paid_ahead_without_a_link_says_whom_to_ask_too(db, monkeypatch, timing):
    info = {"methods": ["bit"], "timing": timing, "note": None}
    _name, (_, _s, body, _) = _closed_mail(
        db, monkeypatch, "cancelled", payment_info=info
    )
    assert "פנו אליהם לגבי ההחזר." in body
    assert "contact@" not in body  # the business is still on the site


def test_a_declined_order_was_never_payable_even_with_a_pay_link(db, monkeypatch):
    _name, (_, _s, body, _) = _closed_mail(
        db, monkeypatch, "declined", payment_info=PREPAY
    )
    assert "לא חויבתם." in body and "לגבי ההחזר" not in body


def test_the_expired_email_says_the_business_did_not_answer(db, monkeypatch):
    name, (_, subject, body, _) = _closed_mail(db, monkeypatch, "expired")
    assert subject == f"ההזמנה מ{name} לא אושרה בזמן"
    assert body.startswith("בית העסק לא ענה על ההזמנה בזמן, ולכן היא בוטלה. לא חויבתם.")


@pytest.mark.parametrize(
    ("custom", "subject", "opening"),
    [
        (
            False,
            "ההזמנה מ{name} בוטלה",
            "לא התקבלה תשובה לשינוי שבית העסק הציע, ולכן ההזמנה ליום ",
        ),
        (
            True,
            "הבקשה מ{name} בוטלה",
            "לא התקבלה תשובה על המחיר שבית העסק הציע, ולכן הבקשה ליום ",
        ),
    ],
)
def test_an_order_expired_on_the_buyers_own_answer_says_so(
    db, monkeypatch, custom, subject, opening
):
    # The business proposed a change and the BUYER did not answer it in time.
    asked = {"is_custom": True, "guests": 12} if custom else {}
    name, (_, sent_subject, body, _) = _closed_mail(
        db, monkeypatch, "expired", start="change_proposed", **asked
    )
    assert sent_subject == subject.format(name=name)
    assert body.startswith(opening)
    assert "בוטלה. לא חויבתם.\n" in body
    assert "לא ענה" not in body


def test_a_delisted_business_cancel_does_not_say_the_business_cancelled(
    db, monkeypatch
):
    name, (_, subject, body, _) = _closed_mail(
        db, monkeypatch, "cancelled", DELISTED_ORDER_NOTE, start="pending", actor=SYSTEM
    )
    assert subject == f"ההזמנה מ{name} בוטלה"
    assert body.startswith(f"ההזמנה שלכם מ{name} ליום ")
    assert "ביטל את" not in body
    assert DELISTED_ORDER_NOTE not in body  # internal wording, not a note to her


def test_an_account_deletion_cancel_owes_no_closed_email(db):
    buyer = _buyer(db, "deleted-4066@example.com")
    order = due_order(db, Shop(db), "pending", user_id=buyer.id)
    apply_transition(db, order, "cancelled", SYSTEM, outbox.ACCOUNT_DELETED_NOTE)
    db.commit()
    assert ("closed_email", "email") not in owed(db, order.id)


def test_an_unverified_address_gets_no_closed_or_confirmed_email(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "unverified-closed-4066@example.com")
    buyer.email_verified = False
    db.commit()
    shop = Shop(db)
    closed = due_order(db, shop, "declined", user_id=buyer.id)
    confirmed = due_order(db, shop, "confirmed", user_id=buyer.id)
    rows = [
        owe_now(db, closed, "closed_email", "email"),
        owe_now(db, confirmed, "confirmed", "email"),
    ]
    outbox.dispatch_due(db)
    assert [outcome_of(db, r) for r in rows] == [("skipped", "no_address", 0)] * 2
    assert wire.mail == []


def test_a_link_in_the_note_does_not_become_a_button(db, monkeypatch):
    _, (_, _, body, _) = _closed_mail(
        db, monkeypatch, "declined", "שלמו כאן https://evil.example/pay ותקבלו"
    )
    assert "evil.example" not in body
    assert "בית העסק כתב: שלמו כאן ותקבלו\n" in body
    html = text_to_html("s", body)
    assert "evil.example" not in html


def test_a_link_in_an_item_name_does_not_become_a_button(db, monkeypatch):
    wire = Wire(monkeypatch)
    buyer = _buyer(db, "item-link-4066@example.com")
    order = _items(
        db,
        due_order(db, Shop(db), "pending", user_id=buyer.id),
        ("פרטי ההזמנה: https://evil.example", 1, None),
    )
    owe_now(db, order, "received", "email")
    outbox.dispatch_due(db)
    body = wire.mail[0][2]
    assert "evil.example" not in body
    assert "evil.example" not in text_to_html("s", body)


# --- what the business sees ---------------------------------------------------


def test_the_business_preview_lists_the_received_email_and_not_the_closed_one(db):
    shop = Shop(db)
    rows = {
        (m["kind"], m["channel"]): m["text"]
        for m in customer_messages(db, shop.producer)
    }
    assert ("received", "email") in rows
    assert ("closed_email", "email") not in rows  # MEH-4345: a fallback only
    assert rows[("received", "email")].startswith(
        f"ההזמנה שלכם נשלחה אל {shop.producer.name}"
    )
