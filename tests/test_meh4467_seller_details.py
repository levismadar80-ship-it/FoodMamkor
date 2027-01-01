"""MEH-4467 — «פרטי המוכר» for a group buy, a rescue bag and a paid sign-up.

The number may be the owner's ID number, so three things are held here:
* it is in no public payload of the offer itself, only on `…/seller`;
* `…/seller` answers only for a public offer that can still be bought;
* the email after the deal names the seller, and a free sign-up names none.
"""

from datetime import timedelta

import pytest

from _test_group_buys_api__common import _make_group_buy, _producer_user
from app.models.email_outbox import EmailOutbox
from app.models.product_orders import ProducerOrderSettings
from app.config import settings
from app.schemas.product_orders import ProducerOrderSettingsIn
from app.services import approved_edit_moderation as moderation
from app.services import business_owner
from app.services import seller_details as service
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_producer, make_user
from test_meh2763_registrations import _event, _experience, _owner, _signup
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401 — fixtures

# ruff: noqa: F811 — the fixtures imported above are test parameters by name.

NUMBER = "512345679"
YESTERDAY = {"event_date": israel_today() - timedelta(days=1)}


def _save_number(db, producer_id):
    db.add(
        ProducerOrderSettings(
            producer_id=producer_id, enabled=False, business_id_number=NUMBER
        )
    )
    db.commit()


@pytest.fixture
def mails(monkeypatch):
    out: list[dict] = []

    def capture(to, subject, body, html=None, **_kw):
        out.append({"to": to, "body": body, "html": html or ""})

    monkeypatch.setattr("app.services.group_buy_notifications.send_email", capture)
    monkeypatch.setattr("app.services.rescue_emails.send_email", capture)
    return out


# ---------- the request, per kind ----------


def test_a_paid_event_names_its_seller_only_when_asked(client, db):
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    ev = _event(db, owner, price=80)
    res = client.get(f"/events/{ev.id}/seller")
    assert res.status_code == 200, res.text
    assert res.json() == {
        "name": owner.producer.name,
        "number": NUMBER,
        "city": owner.producer.city,
        "address": None,
    }
    for public in (f"/events/{ev.id}", "/events", f"/producers/{owner.producer_id}"):
        page = client.get(public)
        assert page.status_code == 200
        assert NUMBER not in page.text, public


@pytest.mark.parametrize(
    "over",
    [
        {},  # free
        {"price": 80, "registration_method": "whatsapp"},
        {"price": 80, "is_active": False},
        {"price": 80, **YESTERDAY},
    ],
    ids=["free", "not_through_the_site", "cancelled", "over"],
)
def test_an_event_that_sells_nothing_here_names_no_seller(client, db, over):
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    ev = _event(db, owner, **over)
    assert client.get(f"/events/{ev.id}/seller").status_code == 404


@pytest.mark.parametrize("status", ["pending", "rejected"])
def test_a_business_off_the_site_names_no_seller(client, db, status):
    owner = _owner(db, status=status)
    _save_number(db, owner.producer_id)
    ev = _event(db, owner, price=80)
    ex = _experience(db, owner, price_per_person=80)
    gb = _make_group_buy(db, owner.producer)
    assert client.get(f"/events/{ev.id}/seller").status_code == 404
    assert client.get(f"/experiences/{ex.id}/seller").status_code == 404
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 404


def test_a_paid_workshop_names_the_hosts_business(client, db):
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    paid = _experience(db, owner, price_per_person=150)
    on_request = _experience(db, owner, price_on_request=True)
    free = _experience(db, owner)
    waiting = _experience(db, owner, price_per_person=150, status="pending")
    assert client.get(f"/experiences/{paid.id}/seller").json()["number"] == NUMBER
    assert client.get(f"/experiences/{on_request.id}/seller").json()["number"] == NUMBER
    assert client.get(f"/experiences/{free.id}/seller").status_code == 404
    assert client.get(f"/experiences/{waiting.id}/seller").status_code == 404
    for public in (f"/experiences/{paid.id}", "/experiences"):
        assert NUMBER not in client.get(public).text, public


def test_a_group_buy_names_its_seller_while_it_is_on_sale(client, db):
    producer, _user = _producer_user(db)
    _save_number(db, producer.id)
    gb = _make_group_buy(db, producer)
    assert client.get(f"/group-buys/{gb.id}/seller").json()["number"] == NUMBER
    for public in (f"/group-buys/{gb.id}", "/group-buys"):
        assert NUMBER not in client.get(public).text, public
    gb.deadline = utc_now() - timedelta(hours=1)
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 404
    # Funded long ago and never marked as handed over: nobody can join it.
    gb.status = "funded"
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 404
    gb.deadline = utc_now() + timedelta(days=1)
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 200
    # The business closed joining: nobody new can buy.
    gb.joins_closed_at = utc_now()
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 404
    gb.joins_closed_at = None
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 200
    gb.status = "cancelled"
    db.commit()
    assert client.get(f"/group-buys/{gb.id}/seller").status_code == 404


def test_a_bag_names_its_seller_while_it_can_be_reserved(client, db, rescue_on, shop):
    _save_number(db, shop["producer"].id)
    offer = _seed_offer(db, shop["location"], qty_total=2, qty_left=2)
    assert client.get(f"/rescue/offers/{offer.id}/seller").json()["number"] == NUMBER
    for public in (f"/rescue/offers/{offer.id}", "/rescue/offers"):
        assert NUMBER not in client.get(public).text, public
    offer.price_agorot = 0  # a gift is no sale (MEH-4900)
    db.commit()
    assert client.get(f"/rescue/offers/{offer.id}/seller").status_code == 404
    offer.price_agorot, offer.qty_left = 1500, 0
    db.commit()
    assert client.get(f"/rescue/offers/{offer.id}/seller").status_code == 404


def test_a_business_that_cannot_take_paid_orders_names_no_seller(
    client, db, rescue_on, shop, monkeypatch
):
    """MEH-3180: joins and reservations are refused, so there is nothing to buy."""
    owner = _owner(db)
    producer, _user = _producer_user(db)
    paths = [
        f"/events/{_event(db, owner, price=80).id}/seller",
        f"/group-buys/{_make_group_buy(db, producer).id}/seller",
        f"/rescue/offers/{_seed_offer(db, shop['location'], qty_total=2, qty_left=2).id}/seller",
    ]
    assert [client.get(path).status_code for path in paths] == [200, 200, 200]
    monkeypatch.setattr("app.services.capabilities.orders_stopped", lambda *_a: True)
    # An event asks the same question for a whole page of them at once.
    monkeypatch.setattr(
        "app.services.capabilities.stopped_among", lambda _db, ids: set(ids)
    )
    assert [client.get(path).status_code for path in paths] == [404, 404, 404]


def test_a_course_that_started_names_no_seller(client, db):
    """Its last meeting is ahead, but the sign-up closed at the first."""
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    course = _experience(db, owner, price_per_person=150, **YESTERDAY)
    assert client.get(f"/experiences/{course.id}/seller").status_code == 404


def test_a_business_with_no_number_answers_with_what_there_is(client, db):
    owner = _owner(db)
    ev = _event(db, owner, price=80)
    seller = client.get(f"/events/{ev.id}/seller").json()
    assert seller["number"] is None
    assert seller["name"] == owner.producer.name


# ---------- the email after the deal ----------


def test_the_sign_up_email_names_the_seller_of_a_paid_place_only(client, db):
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    paid = _event(db, owner, price=80)
    free = _event(db, owner)
    client.post(f"/events/{paid.id}/registrations", json=_signup(email="p@example.com"))
    client.post(f"/events/{free.id}/registrations", json=_signup(email="f@example.com"))
    rows = {r.to_email: r for r in db.query(EmailOutbox).all()}
    assert NUMBER in rows["p@example.com"].body
    assert NUMBER in rows["p@example.com"].html
    assert "המוכר" not in rows["f@example.com"].body


def test_a_group_buy_join_email_names_the_seller(client, db, mails):
    producer, _user = _producer_user(db)
    _save_number(db, producer.id)
    gb = _make_group_buy(db, producer, min_participants=2)
    for i in range(3):  # below the goal, at the goal, after it
        buyer = make_user(db, email=f"seller-{i}@example.com", email_verified=True)
        res = client.post(
            f"/group-buys/{gb.id}/commit",
            headers=auth_header(buyer),
            json={"quantity": 1},
        )
        assert res.status_code == 201, res.text
    to_buyers = [m for m in mails if m["to"].startswith("seller-")]
    assert len(to_buyers) == 4  # the confirmation, two at the goal, one late
    for mail in to_buyers:
        assert f"המוכר: {producer.name} · מס׳ עוסק {NUMBER}" in mail["body"]


def test_a_bag_email_names_the_seller(client, db, mails, rescue_on, shop):
    _save_number(db, shop["producer"].id)
    offer = _seed_offer(db, shop["location"], qty_total=2, qty_left=2)
    buyer = make_user(db, email="bag@example.com", email_verified=True)
    res = client.post(
        "/rescue/orders",
        headers=auth_header(buyer),
        json={"offer_id": str(offer.id), "qty": 1},
    )
    assert res.status_code == 201, res.text
    mail = next(m for m in mails if m["to"] == "bag@example.com")
    assert NUMBER in mail["body"] and NUMBER in mail["html"]


def test_the_line_has_no_gap_when_the_town_or_the_number_is_missing(db):
    producer = make_producer(db)
    producer.name = "מאפיית\nדוגמה"
    producer.city = "חדרה"
    db.commit()
    tail = "מהמקור לא המוכרת ולא צד לעסקה."
    assert service.seller_line(db, producer) == f"המוכר: מאפיית דוגמה · חדרה. {tail}"
    _save_number(db, producer.id)
    producer.city = None
    db.commit()
    assert (
        service.seller_line(db, producer)
        == f"המוכר: מאפיית דוגמה · מס׳ עוסק {NUMBER}. {tail}"
    )


# ---------- the owner's row on the dashboard ----------


def test_the_owner_is_asked_for_the_number_only_while_she_sells(db):
    owner = _owner(db)
    ask = lambda: service.needs_seller_number(db, owner.producer_id, owner.id)  # noqa: E731
    assert ask() is False
    _event(db, owner)  # free
    _event(db, owner, price=80, **YESTERDAY)
    assert ask() is False
    ev = _event(db, owner, price=80)
    assert ask() is True
    ev.is_active = False
    db.commit()
    assert ask() is False
    ex = _experience(db, owner, price_per_person=90)
    assert ask() is True
    ex.is_active = False
    gb = _make_group_buy(db, owner.producer)
    assert ask() is True
    gb.status = "cancelled"
    db.commit()
    assert ask() is False
    _event(db, owner, price=80)
    _save_number(db, owner.producer_id)
    assert ask() is False


def test_a_live_bag_asks_for_the_number(db, rescue_on, shop):
    offer = _seed_offer(db, shop["location"], qty_total=2, qty_left=2)
    assert service.needs_seller_number(db, shop["producer"].id, None) is True
    offer.status = "cancelled"
    db.commit()
    assert service.needs_seller_number(db, shop["producer"].id, None) is False


# --- the address the owner typed for this (31/12/2026) -------------------------

HOME = "סמטת הבית הפרטי 3"
TYPED = "הרצל 5"


def _save_address(db, producer_id, address=TYPED):
    row = db.get(ProducerOrderSettings, producer_id)
    row.seller_address = address
    db.commit()


def test_a_saved_home_address_is_never_the_sellers_address(client, db):
    owner = _owner(db)
    owner.producer.address = HOME
    _save_number(db, owner.producer_id)
    paid = _event(db, owner, price=80)
    seller = client.get(f"/events/{paid.id}/seller")
    assert seller.json()["address"] is None
    assert HOME not in seller.text
    assert HOME not in service.seller_line(db, owner.producer)
    _save_address(db, owner.producer_id)
    seller = client.get(f"/events/{paid.id}/seller")
    assert seller.json()["address"] == TYPED
    assert HOME not in seller.text
    for public in (f"/events/{paid.id}", "/events", f"/producers/{owner.producer_id}"):
        assert TYPED not in client.get(public).text, public


@pytest.mark.parametrize(
    ("typed", "city", "ends"),
    [
        (TYPED, "חיפה", " · הרצל 5, חיפה"),
        ("הרצל 5, חיפה", "חיפה", " · הרצל 5, חיפה"),
        ("דרך חיפה 5", "חיפה", " · דרך חיפה 5, חיפה"),
        (TYPED, None, " · הרצל 5"),
        (None, "חיפה", " · חיפה"),
    ],
)
def test_the_email_line_says_the_town_once(db, typed, city, ends):
    owner = _owner(db)
    owner.producer.city = city
    _save_number(db, owner.producer_id)
    _save_address(db, owner.producer_id, typed)
    line = service.seller_line(db, owner.producer)
    assert ends in line
    assert f"{city}, {city}" not in line


def test_the_owner_types_the_address_and_an_older_form_keeps_it(
    client, db, monkeypatch
):
    seen = []
    verdict = ["APPROVED"]

    def check(texts, surface):
        if texts:
            seen.append((texts, surface))
        return verdict[0]

    monkeypatch.setattr(moderation, "check_or_reject", check)
    monkeypatch.setattr(settings, "product_orders_enabled", True)
    owner = _owner(db)
    url, headers = "/producers/me/order-settings", auth_header(owner)
    read = client.get(url, headers=headers).json()
    assert read["seller_address"] is None
    body = {k: v for k, v in read.items() if k in ProducerOrderSettingsIn.model_fields}
    old_form = {k: v for k, v in body.items() if k != "seller_address"}

    saved = client.put(
        url, json={**body, "seller_address": "  הרצל \n 5 "}, headers=headers
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["seller_address"] == TYPED
    assert seen == [({"seller_address": TYPED}, "seller_address_content")]

    assert client.put(url, json=old_form, headers=headers).status_code == 200
    assert client.get(url, headers=headers).json()["seller_address"] == TYPED
    assert len(seen) == 1  # an unchanged address costs no second check

    cleared = client.put(url, json={**body, "seller_address": "  "}, headers=headers)
    assert cleared.json()["seller_address"] is None


def test_the_next_owner_starts_without_an_address(db):
    owner = _owner(db)
    _save_number(db, owner.producer_id)
    _save_address(db, owner.producer_id)
    business_owner.forget_owner_access(db, owner.producer_id)
    db.commit()
    db.expire_all()
    assert db.get(ProducerOrderSettings, owner.producer_id).seller_address is None
