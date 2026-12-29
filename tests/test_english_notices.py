"""
Module:   test_english_notices
Purpose:  A customer whose account last used the English site gets the emails
          that come later in English, and their links open English pages: a
          product is back, an order time freed up, a cart, what a block
          cancelled. An account with nothing kept stays in Hebrew.
Touches:  the test database, through the real services and routes.
Does NOT: check that the English says what the Hebrew says: a person read the
          two side by side (the PR). It does check that no text is missing.
Related:  backend/app/services/notice_copy*.py, buyer_language.user_language,
          routers/users_me.py keep_site_language
History:  MEH-4467 (creation)
"""

# ruff: noqa: F811 — fixtures are injected by name.

import re
from dataclasses import replace
from datetime import date

import pytest
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES
from app.models.email_outbox import EmailOutbox
from app.models.saved_carts import SavedCart
from app.services import cart_reminder, product_order_slot_alerts, product_restock
from app.services import notice_copy as hebrew
from app.services.buyer_language import notice_day, notice_words
from app.services.email_dates import day_he
from _test_meh3263_order_route__common import (  # noqa: F401
    Shop,
    flag_on,
    sent,
)
from tests.conftest import auth_header, make_user
from tests import test_meh4069_cart_reminder as carts
from tests import test_slot_alerts as slots
from tests.test_meh3227_delist_cascade import _admin
from tests.test_meh4467_block_customer_orders import (  # noqa: F401
    _block,
    customer,
    everything,
)

HEBREW = re.compile(r"[\u0590-\u05FF]")
SHOP = "Hill Bakery"


def _owed(db, kind):
    db.expire_all()
    row = db.query(EmailOutbox).filter_by(kind=kind).one()
    return row.subject, row.body, row.html


def _account(db, locale):
    user = make_user(db, email="b@example.com")
    user.locale = locale
    db.commit()
    return user


# --- one way to each email ----------------------------------------------------


def _restock(client, db, sent, monkeypatch, locale):
    shop = Shop(db)
    shop.producer.name, shop.bread.name, shop.bread.in_stock = SHOP, "Rye", False
    buyer = _account(db, locale)
    headers = auth_header(buyer)
    path = f"/products/{shop.bread.id}/restock-request"
    assert client.put(path, headers=headers).status_code == 204
    shop.bread.in_stock = True
    db.flush()
    assert product_restock.take_due(db, shop.bread) == 1
    db.commit()
    return _owed(db, "back_in_stock")


def _slot(client, db, sent, monkeypatch, locale):
    shop, full = slots._full_shop(client, db, sent)
    shop.producer.name = SHOP
    buyer = _account(db, locale)
    assert slots._ask(client, shop, full, buyer).status_code == 204
    slots._raise_cap(db, shop)
    assert product_order_slot_alerts.notify_freed(db) == 1
    return _owed(db, "slot_freed")


def _cart(client, db, sent, monkeypatch, locale):
    out = []

    def fake(to, subject, body, **k):
        out.append((subject, body, k["html"]))
        return "sent"

    monkeypatch.setattr(cart_reminder, "send_email_result", fake)
    producer, products = carts._business(db, 5)
    producer.name = SHOP
    for i, product in enumerate(products):
        product.name = f"Loaf {i}"
    user = carts._buyer(db)
    user.locale = locale
    db.commit()
    carts._cart(db, user, producer, products, qty=2)
    done = cart_reminder.send_due_reminders(db, now=carts.WEEKDAY_NOON)
    assert done == {"sent": 1}
    assert db.query(SavedCart).one().reminded_at == carts.WEEKDAY_NOON
    return out[0]


EMAILS = {"back in stock": _restock, "time freed": _slot, "cart": _cart}


@pytest.mark.parametrize("name", list(EMAILS))
def test_an_english_account_gets_it_in_english(  # noqa: PLR0913
    client, db, flag_on, sent, monkeypatch, name
):
    subject, body, html = EMAILS[name](client, db, sent, monkeypatch, "en")
    # The plain text of «time freed» has her shop in the subject only, as in Hebrew.
    assert SHOP in subject and SHOP in html
    assert SHOP in body or name == "time freed"
    # The one Hebrew word: the law names the word itself (advertising_mail.py).
    assert not HEBREW.search((subject + body + html).replace("פרסומת", ""))
    assert ("פרסומת" in subject) == (name == "cart")
    assert '<html dir="ltr" lang="en">' in html
    links = re.findall(re.escape(settings.frontend_url) + r"[^\s\"<]*", body + html)
    assert links and all(x.startswith(f"{settings.frontend_url}/en/") for x in links)


@pytest.mark.parametrize("locale", [None, "he", "fr"])
@pytest.mark.parametrize("name", list(EMAILS))
def test_any_other_account_gets_it_in_hebrew(  # noqa: PLR0913
    client, db, flag_on, sent, monkeypatch, name, locale
):
    subject, body, html = EMAILS[name](client, db, sent, monkeypatch, locale)
    assert HEBREW.search(subject) and '<html dir="rtl" lang="he">' in html
    assert "/en/" not in body + html


def test_what_a_block_cancelled_is_listed_in_english(client, db, customer, everything):
    customer.locale = "en"
    db.commit()
    assert _block(client, _admin(db), customer, cancel="true")["orders_cancelled"] == 4
    subject, body, html = _owed(db, "blocked_orders_customer")
    assert subject == "Your open orders on Mehamakor were cancelled"
    lines = [x for x in body.splitlines() if x.startswith("• ")]
    starts = ["Order from ", "Surprise bag from ", "Group buy “", "Sign-up for “"]
    assert len(lines) == 4
    assert all(any(x[2:].startswith(s) for x in lines) for s in starts), lines
    # The day of the order and of the event too, not only the words around it.
    dated = [x for x in lines if x.startswith(("• Order", "• Sign-up"))]
    assert all(re.search(r"(Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day", x) for x in dated)
    assert '<html dir="ltr" lang="en">' in html
    # The businesses are written to in Hebrew.
    for row in db.query(EmailOutbox).filter_by(kind="blocked_orders_business"):
        assert HEBREW.search(row.subject)
        assert all(HEBREW.search(x) for x in row.body.splitlines() if x[:2] == "• ")
        assert not any(x in row.body for x in ("Order from", "Surprise bag", "Sign-up"))


# --- what the account keeps -----------------------------------------------------


@pytest.mark.parametrize(
    ("before", "query", "after"),
    [
        (None, "?locale=en", "en"),
        ("en", "?locale=he", "he"),
        ("en", "?locale=fr", "en"),
        ("en", "", "en"),
        (None, "", None),
    ],
)
def test_the_page_tells_the_account(client, db, before, query, after):
    user = _account(db, before)
    headers = auth_header(user)
    assert client.put(f"/users/me/locale{query}", headers=headers).status_code == 204
    assert client.get("/auth/me", headers=headers).json()["locale"] == after


def test_a_visitor_has_nowhere_to_keep_it(client, db):
    assert client.put("/users/me/locale?locale=en").status_code == 401


def test_the_database_refuses_what_is_not_a_language_code(db):
    user = make_user(db, email="b@example.com")
    user.locale = "E1"
    with pytest.raises(IntegrityError):
        db.commit()
    db.rollback()


# --- another language -------------------------------------------------------------


def test_a_new_language_is_one_entry_and_its_texts(
    client, db, flag_on, sent, monkeypatch
):
    entry = replace(LANGUAGES["en"], rtl=True, brand="Marque", team="Equipe")
    monkeypatch.setitem(LANGUAGES, "fr", entry)
    _, body, html = _restock(client, db, sent, monkeypatch, "fr")
    assert f"{settings.frontend_url}/fr/producer/" in body
    assert '<html dir="rtl" lang="fr">' in html and ">Marque<" in html


@pytest.mark.parametrize("day", range(4, 11))
def test_a_hebrew_day_reads_as_in_the_other_hebrew_emails(day):
    at = date(2027, 1, day)
    assert notice_day(hebrew, at) == day_he(at)


@pytest.mark.parametrize("locale", [k for k in LANGUAGES if k != DEFAULT_LANGUAGE])
def test_no_notice_text_is_missing(locale):
    twin = notice_words(locale)
    names = {n for n in vars(hebrew) if re.fullmatch(r"[A-Z][A-Z_]+", n)}
    missing = {n for n in names if not hasattr(twin, n)}
    assert not missing - {"ADVERTISING_PREFIX"}
    assert not HEBREW.search(notice_day(twin, date(2027, 1, 8)))
    assert len(twin.DAYS) == 7 and twin.SLOT_KIND.keys() == hebrew.SLOT_KIND.keys()
    for name in names:
        ours, theirs = getattr(hebrew, name), getattr(twin, name, "")
        if not isinstance(ours, str) or name == "ADVERTISING_PREFIX":
            continue
        assert not HEBREW.search(theirs.replace("פרסומת", "")), name
        # The same facts are filled in: a missing one is dropped silently.
        assert set(re.findall(r"\{(\w+)\}", ours)) == set(
            re.findall(r"\{(\w+)\}", theirs)
        ), name
    # The law names the word itself, so an advertisement starts with it.
    assert twin.CART_SUBJECT.startswith("פרסומת")
