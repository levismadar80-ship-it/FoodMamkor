"""MEH-4564 — a business can link its table-booking system (Ontopo, Tabit…).

The link is a contact channel ("reservation"): the owner saves it on PUT
/producers/me, the public page reads it, it can be the main button, and the
same guards as the other outgoing links hold (http(s) only, never a link back
to Mehamakor).
"""

import pytest

from app.constants import CONTACT_METHODS
from app.services.chat_business_extras import contact_channel
from tests.conftest import auth_header, make_producer, make_user

BOOKING = "https://ontopo.com/he/il/page/12345"


def _owner(db, **producer_fields):
    producer = make_producer(db, name="מסעדת הזמנות")
    for k, v in producer_fields.items():
        setattr(producer, k, v)
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    db.commit()
    return user, producer


def test_reservation_is_a_contact_method_last_in_the_fallback_order():
    assert CONTACT_METHODS[-1] == "reservation"


def test_owner_saves_booking_link_and_picks_it_as_the_main_button(client, db):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me",
        json={"reservation_url": BOOKING, "primary_contact_method": "reservation"},
        headers=auth_header(user),
    )
    assert resp.status_code == 200, resp.text
    db.refresh(producer)
    assert producer.reservation_url == BOOKING
    assert producer.primary_contact_method == "reservation"


def test_public_detail_carries_the_booking_link(client, db):
    _, producer = _owner(db, reservation_url=BOOKING)
    resp = client.get(f"/producers/{producer.id}")
    assert resp.status_code == 200, resp.text
    assert resp.json()["reservation_url"] == BOOKING


@pytest.mark.parametrize("bad", ["javascript:alert(1)", "ftp://x.co.il/book"])
def test_non_http_booking_link_is_refused(client, db, bad):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me", json={"reservation_url": bad}, headers=auth_header(user)
    )
    assert resp.status_code == 422, resp.text
    db.refresh(producer)
    assert producer.reservation_url is None


def test_booking_link_back_to_mehamakor_is_refused(client, db):
    user, producer = _owner(db)
    resp = client.put(
        "/producers/me",
        json={"reservation_url": "https://mehamakor.co.il/he/x"},
        headers=auth_header(user),
    )
    assert resp.status_code == 422, resp.text
    assert resp.json()["detail"]["code"] == "own_page_link"
    db.refresh(producer)
    assert producer.reservation_url is None


def test_chat_contact_channel_resolves_to_reservation(db):
    _, producer = _owner(
        db, phone=None, reservation_url=BOOKING, primary_contact_method="reservation"
    )
    assert contact_channel(producer) == "reservation"


def test_chat_falls_back_to_reservation_when_it_is_the_only_channel(db):
    _, producer = _owner(
        db, phone=None, reservation_url=BOOKING, primary_contact_method="whatsapp"
    )
    assert contact_channel(producer) == "reservation"
