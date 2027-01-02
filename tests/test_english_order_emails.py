"""
Module:   test_english_order_emails
Purpose:  A buyer who ordered on the English site gets every email about that
          order in English, and nobody else does: the business and a Hebrew order
          stay in Hebrew.
Touches:  the test database, through the real routes and the real outboxes
          (the sends are replaced).
Does NOT: check that the English says what the Hebrew says: a person read the
          two side by side (the PR). It does check that no text is missing.
Related:  backend/app/services/product_order_copy_en.py, product_order_outbox.py,
          product_order_repeat.py, email_layout.py (lang="en"),
          tests/test_english_order_whatsapp.py (the WhatsApp messages)
History:  MEH-4467 (creation)
"""

import inspect
import re
from dataclasses import replace
from datetime import timedelta

import pytest

from app import pricing
from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
)
from app.services import product_order_copy as hebrew
from app.services import product_order_copy_en as english
from app.services import product_order_facts as facts
from app.services import product_order_outbox as outbox
from app.services import product_order_repeat as rep
from app.services.buyer_language import words_in
from app.services.email_branding import TEXT
from app.services.email_layout import text_to_html
from app.utils.clock import utc_now
from tests import test_meh3933_order_repeats as repeats
from tests import test_meh4390_custom_requests as custom_route
from tests._test_meh3263_order_route__common import flag_on, send, sent  # noqa: F401
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order, owe_now
from tests.test_order_emails_one_family import BUSINESS, BUYER

HEBREW = re.compile(r"[\u0590-\u05FF]")
NAME = "Levi Bakery"
WAYS = {
    "pickup": {},
    "delivery": {
        "fulfilment": "delivery",
        "delivery_city": "Haifa",
        "delivery_address": "1 Herzl St",
        "delivery_fee_agorot": 1500,
    },
    "shipping": {
        "fulfilment": "shipping",
        "delivery_city": "Haifa",
        "delivery_address": "1 Herzl St",
    },
    "open hour": {"time_coordinated": True},
}
CUSTOM = {"is_custom": True, "guests": 12, "note": "A cake", "time_coordinated": True}
# Every email of one order to its buyer, with the status it goes out in.
TO_BUYER = {**BUYER, "review_request": "handed"}


@pytest.fixture(autouse=True)
def _all_on(order_messages_on):  # noqa: F811
    """Also the messages whose switch is off (MEH-4467): their texts hold too."""


@pytest.fixture
def mail(monkeypatch):
    """The emails the order outbox sends: (subject, text, html), as delivered."""
    out = []
    # MEH-3180: the «לא הגיע» email is closed until the site owner opens it.
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", True)

    def fake(to, subject, body, html=None, **kwargs):
        out.append((subject, body, html or text_to_html(subject, body)))
        return "sent"

    monkeypatch.setattr(outbox.email_service, "send_email_result", fake)
    return out


def _order(db, status, items=True, **over):
    over.setdefault("buyer_locale", "en")
    if status in ("pending", "change_proposed"):
        over.setdefault("expires_at", utc_now() + timedelta(hours=30))
    shop = Shop(db)
    shop.producer.name = NAME
    buyer = make_user(db, email=f"{shop.id}@example.com")
    order = due_order(db, shop, status, user_id=buyer.id, **over)
    if items:
        lines = (
            {"name": "Sourdough", "qty": 2, "unit_price_agorot": 2800},
            {
                "name": "Tomatoes",
                "qty": 15,
                "unit_price_agorot": 250,
                "price_unit": "100g",
                "price_is_estimate": True,
            },
        )
        db.add_all(ProductOrderItem(order_id=order.id, **line) for line in lines)
    db.commit()
    db.refresh(order)
    return order


def _email(db, mail, order, kind):
    mail.clear()
    if kind == "buyer_thanks":  # MEH-4867: not sent once the thank-you is erased
        order.thanked_at = order.thanked_at or utc_now()
    if kind == "answered_email":
        order.change_answer = "accepted"
    if kind == "late_email":  # MEH-4035: an hour later than it was
        order.late_from_start = order.slot_start
        order.handover_start = order.slot_start + timedelta(hours=1)
        order.handover_end = order.slot_end + timedelta(hours=1)
    if kind == "items_removed":  # none left off: nothing to tell (MEH-4467)
        order.removed_items = [
            {"name": "Challah", "variant_name": None, "qty": 1, "price_unit": "unit"}
        ]
    db.commit()
    row = owe_now(db, order, kind, "email")
    outbox.dispatch_due(db)
    db.refresh(row)
    assert row.outcome == "sent", (kind, row.outcome, row.last_error)
    [email] = mail
    return email


def _all_english(email):
    subject, body, html = email
    for part in email:
        assert not HEBREW.search(part), HEBREW.split(part, 1)[0][-80:]
    assert '<html dir="ltr" lang="en">' in html
    # Every block is mirrored, one added to the frame later too.
    assert "direction:rtl" not in html and 'dir="rtl"' not in html
    # Nothing is left to be filled in, or was left out.
    assert not re.search(r"[{}]|\bNone\b", subject + body)


# A parcel and an order whose hour is still open have no hour to be late for:
# product_order_late refuses them (NO_HOUR_DETAIL).
NO_HOUR = {("late_email", "shipping"), ("late_email", "open hour")}


@pytest.mark.parametrize(
    ("kind", "way"),
    [(k, w) for k in TO_BUYER for w in WAYS if (k, w) not in NO_HOUR],
)
def test_every_email_of_an_english_order_is_english(db, mail, kind, way):
    order = _order(db, TO_BUYER[kind], **WAYS[way])
    email = _email(db, mail, order, kind)
    _all_english(email)
    assert NAME in email[0]
    link = "/en/p" if kind == "review_request" else f"/en/order/{order.id}#t="
    assert link in email[1]


@pytest.mark.parametrize("kind", ["received", "change_email", "closed_email"])
def test_a_custom_request_is_answered_in_english(db, mail, kind):
    order = _order(db, TO_BUYER[kind], items=False, **CUSTOM)
    email = _email(db, mail, order, kind)
    _all_english(email)
    assert "request" in email[0] or kind == "closed_email"


@pytest.mark.parametrize("status", ["declined", "cancelled", "expired"])
@pytest.mark.parametrize("confirmed", [False, True])
def test_a_closed_order_says_who_closed_it_and_only_what_is_true(
    db, mail, status, confirmed
):
    paid = {"confirmed_at": utc_now(), "paid_at": utc_now()} if confirmed else {}
    order = _order(db, status, **paid)
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status="pending",
            to_status=status,
            actor="business",
            note="Out of flour",
        )
    )
    db.commit()
    email = _email(db, mail, order, "closed_email")
    _all_english(email)
    # The site cannot know it once the business had taken the order on.
    assert ("You weren't charged." in email[1]) is not confirmed
    refund = "If you already paid, the money went straight to"
    assert (refund in email[1]) is (confirmed and status == "cancelled")
    assert ("The business wrote: Out of flour" in email[1]) is (status != "expired")


@pytest.mark.parametrize("status", ["pending", "confirmed"])
def test_the_items_and_the_sum_are_drawn_as_a_card(db, mail, status):
    """The frame reads the lines' shape: a price it did not recognise would
    fall back into the sentence around it."""
    kind = "received" if status == "pending" else "confirmed"
    order = _order(db, status, **WAYS["delivery"])
    html = _email(db, mail, order, kind)[2]
    cells = [
        re.sub(r"<[^>]+>", "", c).replace("\u200e", "").replace("\xa0", " ")
        for c in re.findall(r"<td[^>]*>([^<]+)</td>", html)
    ]
    for wanted in ("2 × Sourdough", "₪56", "1.5 kg Tomatoes", "about ₪37.50"):
        assert wanted in cells
    assert cells[cells.index("Delivery fee") + 1] == "₪15"
    assert cells[cells.index("To pay") + 1] == "₪71"
    assert f"font-weight:bold;font-size:16px;color:{TEXT};text-align:left" in html


def test_towns_are_shown_by_their_english_name(db, mail):
    order = _order(db, "confirmed")
    order.producer.city = "חיפה"
    db.commit()
    body = _email(db, mail, order, "confirmed")[1]
    assert "Seller: Levi Bakery · " in body and " · Haifa. Mehamakor" in body


@pytest.mark.parametrize("street", ["1 Herzl St", "1 Herzl St, חיפה"])
def test_the_delivery_town_is_the_name_she_picked(db, mail, street):
    """The order stores the Hebrew name; the English site showed her «Haifa»."""
    way = {**WAYS["delivery"], "delivery_city": "חיפה", "delivery_address": street}
    body = _email(db, mail, _order(db, "confirmed", **way), "confirmed")[1]
    assert "Delivery address: 1 Herzl St, Haifa\n" in body


@pytest.mark.parametrize(
    ("typed", "shown"),
    [
        ("הרצל 5, חיפה", "הרצל 5, Haifa"),
        ("חיפה", "Haifa"),
        # A street named after its town is a street.
        ("דרך חיפה", "דרך חיפה"),
        ("הרצל 5, בית שלי", "הרצל 5, בית שלי"),
        ("Stand 4, the market", "Stand 4, the market"),
    ],
)
def test_only_the_town_of_an_address_is_shown_in_english(typed, shown):
    assert english.town(typed) == shown and hebrew.town(typed) == typed


def test_the_pickup_address_and_a_street_named_after_a_town(db, mail, monkeypatch):
    monkeypatch.setattr(facts, "pickup_place", lambda db, order: "הרצל 5, חיפה")
    body = _email(db, mail, _order(db, "confirmed"), "confirmed")[1]
    assert "Pickup address: הרצל 5, Haifa\n" in body
    way = {**WAYS["delivery"], "delivery_city": "חיפה", "delivery_address": "דרך חיפה"}
    body = _email(db, mail, _order(db, "confirmed", **way), "confirmed")[1]
    assert "Delivery address: דרך חיפה\n" in body


@pytest.mark.parametrize("kind", list(BUSINESS))
def test_the_business_reads_hebrew_about_an_english_order(db, mail, kind):
    """The same email, to the letter, as for an order from the Hebrew site."""
    # MEH-4467: this email goes only while she still can't come.
    cant = {"arrival_cant_at": utc_now()} if kind == "buyer_cant_come" else {}
    if kind == "change_asked":  # MEH-4467: it goes only while the request waits
        cant = {"change_asked_at": utc_now(), "asked_address": "הרצל 5"}
    order = _order(db, BUSINESS[kind], **cant)
    english_order = _email(db, mail, order, kind)
    order.buyer_locale = None
    db.query(outbox.ProductOrderNotification).delete()
    db.commit()
    assert _email(db, mail, order, kind) == english_order
    assert HEBREW.search(english_order[1])


@pytest.mark.parametrize("locale", [None, "he"])
@pytest.mark.parametrize("kind", list(TO_BUYER))
def test_a_hebrew_order_keeps_its_hebrew_emails(db, mail, kind, locale):
    order = _order(db, TO_BUYER[kind], buyer_locale=locale)
    subject, body, html = _email(db, mail, order, kind)
    assert HEBREW.search(subject) and '<html dir="rtl" lang="he">' in html
    assert "/en/" not in body


@pytest.mark.parametrize("rtl", [True, False])
def test_a_new_language_is_one_entry_and_its_texts(db, mail, monkeypatch, rtl):
    """No migration and no change to the sending: the entry alone turns it on."""
    entry = replace(LANGUAGES["en"], rtl=rtl, brand="Marque", team="Equipe")
    monkeypatch.setitem(LANGUAGES, "fr", entry)
    order = _order(db, "confirmed", buyer_locale="fr")
    subject, body, html = _email(db, mail, order, "confirmed")
    assert f"/fr/order/{order.id}#t=" in body
    way, other = ("rtl", "ltr") if rtl else ("ltr", "rtl")
    assert f'<html dir="{way}" lang="fr">' in html
    assert f"direction:{way}" in html and f"direction:{other}" not in html
    assert ">Marque<" in html and ">Equipe<" in html
    assert not HEBREW.search(subject + body + html)


def test_an_order_in_a_language_the_site_dropped_reads_hebrew(db, mail):
    order = _order(db, "confirmed", buyer_locale="fr")
    assert HEBREW.search(_email(db, mail, order, "confirmed")[0])


@pytest.mark.parametrize("locale", [k for k in LANGUAGES if k != DEFAULT_LANGUAGE])
def test_no_buyer_text_is_missing(locale):
    """A new text in the Hebrew file fails here until every language has it, or it is
    named below as one that only a business reads or a mechanism."""
    not_the_buyers = {
        "NEW_ORDER_SUBJECT",
        "WAITING_SUBJECT",
        "NEW_ORDER_AUTO_SUBJECT",
        "BUYER_CANCELLED_SUBJECT",
        "BUYER_CANT_COME_SUBJECT",
        "BUYER_CANT_COME_BODY",
        "ORDER_NEWS",
        "NEW_ORDER_SUMMARY",
        "NEW_ORDER_OPENING",
        "NEW_ORDER_OPENING_BY",
        "NEW_ORDER_AUTO_OPENING",
        "BUSINESS_ITEMS_HEADING",
        "BUSINESS_SUBJECT",
        "MARK_REMINDER_SUBJECT",
        "MARK_REMINDER_BODY",
        # MEH-4467: the buyer's request to move an order; the business reads it.
        "ASKED_DAY",
        "ASKED_ADDRESS",
        "ASKED_SHIP_ADDRESS",
        "CHANGE_ASKED_SUBJECT",
        "CHANGE_ASKED_BODY",
        "CHANGE_ASKED_ADDRESS_LINE",
        "REPEAT_PRICE_BUSINESS",
        "REPEAT_PRICE_WHY_WAITING",
        "CUSTOM_NEW_SUBJECT",
        "CUSTOM_NEW_BODY",
        "CUSTOM_WAITING_SUBJECT",
        "CUSTOM_WAITING_BODY",
        # The note of an edit in the order's history, which the business reads.
        "PRICE_CHANGED_NOTE",
        # Numbers and separators, with no words in them.
        "GRAMS_PER_STEP",
        "GRAMS_PER_KG",
        "ITEM_OPTION_QTY",
    }
    names = {n for n in vars(hebrew) if re.fullmatch(r"[A-Z][A-Z_]+", n)}
    twin = words_in(locale)
    assert names - set(vars(twin)) == not_the_buyers
    assert not HEBREW.search(twin.REPEAT_OTHER_REASON)  # Hebrew shows the reason
    for name in ("town", "paid_refund_line"):
        assert inspect.isfunction(getattr(twin, name)), name
        assert callable(getattr(hebrew, name)), name
    for name in names - not_the_buyers:
        ours, theirs = getattr(hebrew, name), getattr(twin, name)
        assert not HEBREW.search(str(theirs)), name
        if isinstance(ours, dict):
            assert set(ours) == set(theirs), name
        # The same facts are filled in: a missing one is dropped silently.
        fields = [
            set(re.findall(r"\{(\w+)[:}]", str(value))) for value in (ours, theirs)
        ]
        assert fields[0] == fields[1], name


# --- where the language comes from ------------------------------------------------


@pytest.mark.parametrize(
    ("query", "stored"),
    [("", None), ("?locale=en", "en"), ("?locale=he", "he"), ("?locale=fr", None)],
)
def test_the_site_she_ordered_on_is_kept(client, db, flag_on, sent, query, stored):  # noqa: F811
    """An unknown value is dropped: it must not cost the business an order."""
    post = client.post
    client.post = lambda url, **kw: post(
        url + (query if url == "/product-orders" else ""), **kw
    )
    res = send(client, Shop(db), sent)
    assert res.status_code == 201, res.text
    assert db.query(ProductOrder).one().buyer_locale == stored


def test_a_custom_request_keeps_the_site_too(client, db, flag_on, sent):  # noqa: F811
    post = client.post
    client.post = lambda url, **kw: post(
        url + ("?locale=en" if url.endswith("/custom") else ""), **kw
    )
    res = custom_route._send(client, custom_route._shop(db), sent)
    assert res.status_code == 201, res.text
    assert db.query(ProductOrder).one().buyer_locale == "en"


# --- a weekly order ----------------------------------------------------------------

_one_clock = repeats._one_clock
_a_buyer = repeats._a_buyer


@pytest.fixture
def weekly(client, db, flag_on, sent):  # noqa: F811
    """A weekly order started on the English site: (shop, repeat)."""
    shop = Shop(db)
    shop.producer.name = NAME
    db.commit()
    assert repeats._order(client, shop, sent).status_code == 201
    [order] = repeats._orders(db, shop)
    order.buyer_locale = "en"
    db.commit()
    [repeat] = repeats._repeats(db, shop)
    return shop, repeat


def test_the_order_of_next_week_is_english_too(db, weekly):
    shop, repeat = weekly
    repeats._to_due(repeat)
    assert rep.run_due(db, repeats._Clock.now).made == 1
    assert [o.buyer_locale for o in repeats._orders(db, shop)] == ["en", "en"]


@pytest.mark.parametrize("reason", [rep._NOT_TAKING_REASON, "אין מקום"])
@pytest.mark.parametrize("skipped", [1, 2])
def test_a_skipped_week_is_told_to_each_side_in_its_language(
    db, weekly, reason, skipped
):
    _, repeat = weekly
    repeat.skipped_in_row = skipped
    rep._mail_skipped(db, repeat, repeat.last_slot_start, reason)
    db.commit()
    [buyer] = repeats._mails(db, "order_repeat_skipped_buyer")
    _all_english((buyer.subject, buyer.body, buyer.html))
    not_taking = english.REPEAT_NOT_TAKING in buyer.body
    assert not_taking is (reason == rep._NOT_TAKING_REASON)
    assert f"{settings.frontend_url}/en/" in buyer.body
    [business] = repeats._mails(db, "order_repeat_skipped_business")
    assert HEBREW.search(business.subject) and business.html is None


@pytest.mark.parametrize(
    ("by", "blocked"), [("system", False), ("business", False), ("system", True)]
)
def test_a_stopped_weekly_order_is_told_in_english(db, weekly, by, blocked):
    _, repeat = weekly
    rep._stop(db, repeat, by, utc_now(), blocked=blocked)
    db.commit()
    [buyer] = repeats._mails(db, "order_repeat_stopped_buyer")
    _all_english((buyer.subject, buyer.body, buyer.html))


@pytest.mark.parametrize("can_cancel", [True, False])
def test_a_changed_price_is_told_in_english(db, monkeypatch, can_cancel):
    from app.services import product_order_actions as actions

    change = rep.PriceChange(before=1000, after=1250)
    monkeypatch.setattr(rep, "price_change", lambda db, order: change)
    monkeypatch.setattr(actions, "buyer_can_cancel", lambda *a: can_cancel)
    order = _order(db, "pending")
    text = rep.with_price_line(db, order, "Opening\nRest", "buyer")
    assert text.startswith("Opening\nThe total of your weekly order changed from ₪10")
    assert "to ₪12.50." in text and not HEBREW.search(text)
    assert ("cancel this week's order" in text) is can_cancel
    assert HEBREW.search(rep.with_price_line(db, order, "Opening\nRest", "business"))
