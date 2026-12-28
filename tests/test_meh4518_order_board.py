"""
Module:   test_meh4518_order_board
Purpose:  GET /producers/me/product-orders/board returns, in one response,
          what the orders tab used to read with ~15 requests (one per status,
          two per closed status, plus the owed list): every open order, the
          latest page of each closed status, and every owed order, once each.
          One board load is one request against the rate limit.
Related:  backend/app/routers/product_order_business.py (order_board),
          frontend/lib/product-orders.js (loadOrders)
History:  MEH-4518 (creation)
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

from datetime import timedelta

from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from tests.test_producer_staff import _staff, mails  # noqa: F401
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

BOARD = "/producers/me/product-orders/board"


def _ids(response):
    assert response.status_code == 200, response.text
    body = response.json()
    ids = [order["id"] for order in body["orders"]]
    assert body["total"] == len(ids)
    return ids


def test_every_open_order_and_the_latest_page_of_each_closed_status(client, db, flag_on):
    shop = Shop(db)
    now = utc_now()
    open_ids = {
        str(stored_order(db, shop, status, slot_start=now + timedelta(days=i), slot_end=now + timedelta(days=i, hours=1)).id)
        for i, status in enumerate(["pending", "change_proposed", "confirmed", "ready"])
    }
    # 52 handed: only the latest 50 come, as the old «latest page» read did.
    handed = [
        stored_order(db, shop, "handed", slot_start=now - timedelta(days=60 - i), slot_end=now - timedelta(days=60 - i, hours=-1), paid_at=now)
        for i in range(52)
    ]
    cancelled = stored_order(db, shop, "cancelled")
    ids = _ids(client.get(BOARD, headers=shop.headers))
    assert len(ids) == len(set(ids)), "an order came twice"
    got = set(ids)
    assert open_ids <= got
    assert str(cancelled.id) in got
    assert {str(o.id) for o in handed[2:]} <= got
    assert not ({str(o.id) for o in handed[:2]} & got), "the two oldest handed are past the page"


def test_an_owed_order_comes_once_even_when_it_is_also_open(client, db, flag_on):
    shop = Shop(db)
    confirmed = stored_order(db, shop, "confirmed")  # open, and owed (not paid)
    ids = _ids(client.get(BOARD, headers=shop.headers))
    assert ids.count(str(confirmed.id)) == 1


def test_staff_see_closed_orders_for_seven_days_only(client, db, flag_on, mails):
    shop = Shop(db)
    now = utc_now()
    recent = stored_order(db, shop, status="handed", closed_at=now - timedelta(days=6))
    old = stored_order(db, shop, status="handed", closed_at=now - timedelta(days=8))
    person = _staff(client, db, shop, mails)
    assert set(_ids(client.get(BOARD, headers=auth_header(person)))) == {str(recent.id)}
    assert set(_ids(client.get(BOARD, headers=shop.headers))) == {str(recent.id), str(old.id)}


def test_another_business_orders_never_come(client, db, flag_on):
    mine, theirs = Shop(db), Shop(db)
    stored_order(db, theirs, "pending")
    assert _ids(client.get(BOARD, headers=mine.headers)) == []


def test_an_owed_handed_order_older_than_the_page_still_comes(client, db, flag_on):
    shop = Shop(db)
    now = utc_now()
    # Handed and unpaid after the mark existed, but older than 50 newer paid ones.
    owed = stored_order(
        db, shop, "handed",
        slot_start=now - timedelta(days=90), slot_end=now - timedelta(days=90, hours=-1),
        handed_at=now - timedelta(days=1),
    )
    for i in range(50):
        stored_order(
            db, shop, "handed",
            slot_start=now - timedelta(days=60 - i), slot_end=now - timedelta(days=60 - i, hours=-1),
            paid_at=now,
        )
    ids = _ids(client.get(BOARD, headers=shop.headers))
    assert ids.count(str(owed.id)) == 1
    assert ids[-1] == str(owed.id), "the owed orders come after the lists"


def test_the_order_is_open_soonest_first_then_each_closed_page_ascending(client, db, flag_on):
    shop = Shop(db)
    now = utc_now()

    def at(status, days, **over):
        start = now + timedelta(days=days)
        return str(stored_order(db, shop, status, slot_start=start, slot_end=start + timedelta(hours=1), **over).id)

    later_pending = at("pending", 3)
    sooner_pending = at("pending", 1)
    confirmed = at("confirmed", 2, paid_at=now)
    old_handed = at("handed", -5, paid_at=now)
    new_handed = at("handed", -2, paid_at=now)
    cancelled = at("cancelled", -1)
    assert _ids(client.get(BOARD, headers=shop.headers)) == [
        sooner_pending, later_pending, confirmed, old_handed, new_handed, cancelled,
    ]


def test_guards(client, db, flag_on):
    assert client.get(BOARD).status_code == 401
    consumer = make_user(db, email="c4518board@example.com")
    assert client.get(BOARD, headers=auth_header(consumer)).status_code == 403


def test_off_when_ordering_is_off(client, db):
    shop = Shop(db)
    assert client.get(BOARD, headers=shop.headers).status_code == 404
