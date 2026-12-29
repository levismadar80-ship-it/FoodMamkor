"""
Module:   test_english_rescue_bags
Purpose:  A buyer whose account last used the English site reads every email
          about her surprise bag in English, with links to English pages; the
          buyer beside her, and the business, read Hebrew.
Touches:  the test database, through the real routes and jobs; the send itself
          is caught.
Does NOT: check that no text is missing in a language: booking_copy is checked
          whole in test_english_group_buys.py.
Related:  backend/app/services/rescue_emails.py, rescue_notify.py,
          rescue_reminders.py, rescue_no_show.py, booking_copy*.py
History:  MEH-4467 (creation)
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
import re
from dataclasses import replace
from datetime import date, timedelta
from html import unescape

import pytest
from fastapi import BackgroundTasks

from app.config import settings
from app.data.site_languages import LANGUAGES
from app.models.email_outbox import EmailOutbox
from app.models.models import RescueOrder
from app.services import rescue_emails, rescue_no_show, rescue_notify
from app.services.booking_cancellations import _cancel_live_bags
from app.services.buyer_language import CustomerEmail
from app.services.prepay_copy import Prepay
from app.services.rescue_reminders import (
    queue_evening_reminders,
    queue_morning_reminders,
)
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests.test_meh3702_rescue_tomorrow import (
    _at,
    _morning_offer,
    _order,
    _today,
    _tomorrow_offer,
    _yesterday_evening,
)
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

HEBREW = re.compile(r"[\u0590-\u05FF]")
EN, HE = "en@example.com", "he@example.com"
SHOP = "Hill Bakery"


@pytest.fixture
def mails(monkeypatch):
    """(to, subject, body, html) of every send."""
    out = []

    def fake(to, subject, body, html=None, **opts):
        out.append((str(to), subject, body, html))

    monkeypatch.setattr(rescue_emails, "send_email", fake)
    monkeypatch.setattr(rescue_no_show, "send_email", fake)
    return out


@pytest.fixture
def bakery(db, shop, rescue_on):
    """A business whose own words are in Latin letters: any Hebrew left in an
    English email is ours."""
    shop["producer"].name = SHOP
    shop["location"].address = "10 Prophets St"
    db.commit()
    return shop


def _buyers(db, second="en"):
    people = [make_user(db, email=EN), make_user(db, email=HE)]
    people[0].locale = second
    db.commit()
    return people


def _reserve(client, offer, buyer):
    r = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    )
    assert r.status_code == 201, r.text
    return r.json()


def _reserved(client, db, bakery):
    offer = _tomorrow_offer(db, bakery["location"])
    for buyer in _buyers(db):
        _reserve(client, offer, buyer)


def _you_cancelled(client, db, bakery):
    offer = _tomorrow_offer(db, bakery["location"])
    for buyer in _buyers(db):
        order = _reserve(client, offer, buyer)
        path = f"/rescue/orders/{order['id']}/cancel"
        r = client.post(path, headers=auth_header(buyer))
        assert r.status_code == 200, r.text


def _business_cancelled(client, db, bakery):
    offer = _tomorrow_offer(db, bakery["location"])
    for buyer in _buyers(db):
        _reserve(client, offer, buyer)
    path = f"/rescue/offers/{offer.id}/cancel"
    r = client.post(path, headers=auth_header(bakery["owner"]))
    assert r.status_code == 200, r.text


def _delisted(client, db, bakery):
    offer = _tomorrow_offer(db, bakery["location"])
    for buyer in _buyers(db):
        _reserve(client, offer, buyer)
    tasks = BackgroundTasks()
    assert _cancel_live_bags(db, bakery["producer"], tasks) == 2
    for task in tasks.tasks:
        task.func(*task.args, **task.kwargs)


def _no_show(client, db, bakery):
    now = utc_now()
    offer = _seed_offer(
        db,
        bakery["location"],
        pickup_start=now - timedelta(hours=3),
        pickup_end=now - timedelta(hours=1),
        cancel_until=now - timedelta(hours=4),
    )
    for code, buyer in zip(("1111", "2222"), _buyers(db)):
        order = RescueOrder(
            offer_id=offer.id, user_id=buyer.id, qty=1, pickup_code=code
        )
        db.add(order)
        db.commit()
        path = f"/rescue/orders/{order.id}/no-show"
        r = client.post(path, headers=auth_header(bakery["owner"]))
        assert r.status_code == 200, r.text


# The way, and the subject the English reader gets.
WAYS = [
    (_reserved, f"Your bag from {SHOP} is reserved"),
    (_you_cancelled, f"Your reservation at {SHOP} is cancelled"),
    (_business_cancelled, f"The bag from {SHOP} is cancelled"),
    (_delisted, f"The bag from {SHOP} is cancelled"),
    (_no_show, f"Your bag from {SHOP} wasn't picked up"),
]


def _is_english(subject, body, html):
    assert not HEBREW.search(subject + body + html), body
    assert '<html dir="ltr" lang="en">' in html
    links = re.findall(re.escape(settings.frontend_url) + r"[^\s\"<]*", body + html)
    assert all(x.startswith(f"{settings.frontend_url}/en/") for x in links)


def _is_hebrew(subject, body, html):
    assert HEBREW.search(subject) and "/en/" not in body + html
    assert "Hello" not in body and "The Mehamakor team" not in body
    assert '<html dir="rtl" lang="he">' in html


@pytest.mark.parametrize("case", WAYS, ids=lambda c: c[0].__name__)
def test_each_buyer_reads_her_own_language(client, db, bakery, mails, case):
    way, title = case
    way(client, db, bakery)
    [english] = [m for m in mails if m[0] == EN and m[1] == title]
    _is_english(*english[1:])
    hebrew = [m for m in mails if m[0] == HE]
    assert hebrew
    for mail in hebrew:
        _is_hebrew(*mail[1:])


def test_the_code_email_says_tomorrow_and_the_town_in_english(
    client, db, bakery, mails
):
    _reserved(client, db, bakery)
    [(_, _, body, _)] = [m for m in mails if m[0] == EN]
    assert "Pickup tomorrow 18:00–20:00, 10 Prophets St, Haifa." in body
    assert "Free cancellation until tomorrow at 17:30." in body
    assert f"Seller: {SHOP}" in body


@pytest.mark.parametrize("evening", [False, True])
def test_the_reminder_is_in_her_language(db, bakery, evening):
    if evening:
        day = _today() + timedelta(days=1)
        hours = {"pickup_start": _at(day, 6), "pickup_end": _at(day, 8)}
        offer = _tomorrow_offer(
            db, bakery["location"], cancel_until=_at(day, 5), **hours
        )
        run, at, title = queue_evening_reminders, 20, "tomorrow"
    else:
        offer = _morning_offer(db, bakery["location"])
        run, at, title = queue_morning_reminders, 8, "today"
    for code, buyer in zip(("1111", "2222"), _buyers(db)):
        _order(db, offer, buyer, code=code, created_at=_yesterday_evening())
    assert run(db, today=_today(), now=_at(_today(), at))["queued"] == 2
    rows = {r.to_email: r for r in db.query(EmailOutbox).all()}
    row = rows[EN]
    assert row.subject == f"Pick up your bag from {SHOP} {title}"
    _is_english(row.subject, row.body, row.html)
    hebrew = rows[HE]
    _is_hebrew(hebrew.subject, hebrew.body, hebrew.html)
    # The evening run writes the day before: both days are tomorrow.
    if evening:
        assert "Pickup tomorrow 06:00" in row.body
        assert "until tomorrow at 05:00." in row.body
        assert "איסוף מחר 06:00" in hebrew.body and "היום" not in hebrew.body
    else:
        assert "Pickup today" in row.body and "איסוף היום" in hebrew.body


def test_who_may_have_paid_gets_a_link_to_her_own_site(
    client, db, bakery, mails, monkeypatch
):
    monkeypatch.setattr(rescue_notify, "bag_may_have_paid", lambda *a: True)
    _you_cancelled(client, db, bakery)
    page = f"/producer/{bakery['producer'].id}"
    said = {to: html for to, subject, _, html in mails if "reserved" not in subject}
    assert f"{settings.frontend_url}/en{page}" in said[EN]
    assert f"{settings.frontend_url}{page}" in said[HE]


def _shown(html):
    """The words of the page, as she reads them."""
    return unescape(re.sub(r"<[^>]+>", "", html)).replace("\xa0", " ")


def _card(**over):
    facts = dict(
        producer_name=SHOP,
        producer_id="p",
        pickup_code="1234",
        total_agorot=4000,
        pickup_from="10:00",
        pickup_until="11:00",
        address="",
        cancel_until=None,
        locale="en",
    )
    return rescue_emails.render_reservation_email(
        rescue_emails.ReservationEmail(**{**facts, **over})
    )


LINK = Prepay(link="https://www.bitpay.co.il/x", deposit=False)
ASKS = [
    ({}, "Say it at pickup and pay 40 ₪."),
    ({"prepay": LINK}, "The business asks you to pay 40 ₪ in advance."),
    ({"prepay": replace(LINK, deposit=True)}, "asks for a deposit."),
    ({"paid": True}, "The business confirmed your payment arrived"),
    ({"paid": True, "timing": "deposit"}, "confirmed your deposit arrived"),
    ({"timing": "advance"}, "If you already paid, pay only what is left."),
]


@pytest.mark.parametrize(("facts", "says"), ASKS)
def test_every_way_to_pay_is_said_in_english(facts, says):
    subject, body, html = _card(**facts)
    assert says in body and not HEBREW.search(subject + body + html)
    assert _shown(html).count(says) == 1


def test_who_may_have_paid_is_told_in_english_whom_to_ask(mails):
    who = CustomerEmail(EN, "en")
    rescue_emails.send_cancel_email(who, SHOP, may_have_paid=True)
    rescue_emails.send_business_cancel_email(who, SHOP, may_have_paid=True)
    rescue_emails.send_delisted_cancel_email(who, SHOP, may_have_paid=True)
    assert len(mails) == 3
    for _, _, body, html in mails:
        assert f"the money went straight to {SHOP}" in body
        assert "nothing to pay" not in body
        assert not HEBREW.search(body + html)
    # She has no page left to reach the business by.
    assert "Write to us: contact@" in mails[2][2]


@pytest.mark.parametrize("active", [2, 3])
def test_a_block_says_in_english_when_she_may_reserve_again(mails, active):
    rescue_no_show.send_no_show_email(
        CustomerEmail(EN, "en"),
        SHOP,
        date(2027, 1, 7),
        active=active,
        open_again=date(2027, 1, 8),
    )
    [(_, _, body, html)] = mails
    assert "You can reserve again from Friday, 08.01.2027." in body
    assert ("second no-show" in body) == (active == 2)
    assert not HEBREW.search(body + html)


def test_a_new_language_is_one_entry_and_its_texts(
    client, db, bakery, mails, monkeypatch
):
    entry = replace(LANGUAGES["en"], rtl=True, brand="Marque", team="Equipe")
    monkeypatch.setitem(LANGUAGES, "fr", entry)
    offer = _tomorrow_offer(db, bakery["location"])
    _reserve(client, offer, _buyers(db, second="fr")[0])
    [(_, _, body, html)] = [m for m in mails if m[0] == EN]
    assert f"{settings.frontend_url}/fr/producer/" in body
    assert '<html dir="rtl" lang="fr">' in html and ">Marque<" in html
