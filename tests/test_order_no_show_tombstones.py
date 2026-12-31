"""
Module:   test_order_no_show_tombstones
Purpose:  The two-no-shows rule of on-site orders counts the same after an
          order lost its buyer's details: the marks that counted go on
          counting for their own ninety days, as a keyed hash of the phone and
          a time, and nothing else is kept.
Touches:  Postgres test DB via TestClient.
Related:  backend/app/services/product_order_no_show.py ·
          product_order_privacy.py · retention_purge.py ·
          tests/test_meh3225_no_show_tombstones.py (the same for rescue bags)
History:  MEH-4467 (creation)
"""

import hashlib
import hmac
from datetime import timedelta

import pytest

from app.models.order_no_show_tombstones import ProductOrderNoShowTombstone
from app.models.product_orders import ProductOrder
from app.services import product_order_no_show
from app.services.product_order_create import PHONE_BLOCKED_DETAIL
from app.services.product_order_no_show import (
    NO_SHOW_LIMIT,
    NO_SHOW_WINDOW,
    keep_no_shows,
    phone_no_shows,
    phone_hash,
)
from app.services.retention_purge import run_purge
from app.utils.clock import ISRAEL_TZ, israel_day_start, israel_today, utc_now
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import OTHER_PHONE, owner_no_show
from tests.conftest import auth_header, make_user
from tests.test_meh3263_order_route import PHONE_STORED, Shop

flag_on = route.flag_on
sent = route.sent
RECENT = timedelta(days=3)


def _leaves(client, db, shop, *, marks=NO_SHOW_LIMIT, ago=RECENT, **over):
    """A buyer with `marks` no-shows deletes her account."""
    buyer = make_user(db, email="left@example.com")
    day = utc_now() - ago  # the day of the order is what counts, not the mark's
    over = {"slot_start": day - timedelta(hours=1), "slot_end": day, **over}
    for _ in range(marks):
        owner_no_show(db, shop, user_id=buyer.id, closed_at=day, **over)
    res = client.post(
        "/auth/me/delete", json={"password": "Zx7Yp9Mq2Lr4"}, headers=auth_header(buyer)
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    assert {o.customer_phone for o in db.query(ProductOrder).all()} <= {""}


def test_the_count_stays_when_the_orders_lose_the_phone(client, db, flag_on, sent):
    shop = Shop(db)
    _leaves(client, db, shop)
    res = route.send(client, shop, sent)
    assert res.status_code == 403, res.text
    assert PHONE_BLOCKED_DETAIL["message"] in res.text


def test_one_no_show_or_another_phone_is_not_refused(client, db, flag_on, sent):
    shop = Shop(db)
    _leaves(client, db, shop, marks=NO_SHOW_LIMIT - 1)
    assert route.send(client, shop, sent).status_code == 201
    assert phone_no_shows(db, PHONE_STORED, utc_now()) == NO_SHOW_LIMIT - 1


def test_the_other_phone_orders_as_usual(client, db, flag_on, sent):
    shop = Shop(db)
    _leaves(client, db, shop)
    assert route.send(client, shop, sent, phone=OTHER_PHONE).status_code == 201


@pytest.mark.parametrize(
    "over",
    [
        {"source": "owner"},
        {"buyer_answer": "came", "buyer_answer_at": utc_now() + timedelta(days=1)},
    ],
    ids=["added-by-the-business", "she-says-she-came"],
)
def test_a_mark_that_did_not_count_leaves_nothing(client, db, flag_on, over):
    _leaves(client, db, Shop(db), **over)
    assert db.query(ProductOrderNoShowTombstone).count() == 0


def test_only_the_hash_and_the_day_are_kept(client, db, flag_on):
    _leaves(client, db, Shop(db))
    rows = db.query(ProductOrderNoShowTombstone).all()
    assert [r.phone_hash for r in rows] == [phone_hash(PHONE_STORED)] * NO_SHOW_LIMIT
    assert PHONE_STORED not in rows[0].phone_hash
    # The day, never the moment: an exact time would lead back to the order.
    day = israel_day_start((utc_now() - RECENT).astimezone(ISRAEL_TZ).date())
    for r in rows:
        assert (r.closed_at, r.created_at, r.updated_at) == (day, day, day)
    assert set(ProductOrderNoShowTombstone.__table__.columns.keys()) == {
        "id",
        "phone_hash",
        "closed_at",
        "created_at",
        "updated_at",
    }


def test_it_ends_with_the_ninety_days(client, db, flag_on, sent):
    """It stops counting on its last day, and the purge deletes the row."""
    shop = Shop(db)
    _leaves(client, db, shop, ago=NO_SHOW_WINDOW - timedelta(days=2))
    later = utc_now() + timedelta(days=3)
    assert phone_no_shows(db, PHONE_STORED, utc_now()) == NO_SHOW_LIMIT
    assert phone_no_shows(db, PHONE_STORED, later) == 0
    assert run_purge(db).order_tombstones_deleted == 0
    assert run_purge(db, now=later).order_tombstones_deleted == NO_SHOW_LIMIT
    assert db.query(ProductOrderNoShowTombstone).count() == 0


def test_a_hash_kept_today_is_found_in_ninety_days(monkeypatch):
    """The stored rows are only ever matched by this value. A changed prefix or
    key order would quietly let every blocked phone order again."""
    monkeypatch.setattr(product_order_no_show.settings, "secret_key", "k" * 32)
    digest = hmac.new(b"k" * 32, b"order-no-show:972501234567", hashlib.sha256)
    assert phone_hash("972501234567") == digest.hexdigest()


def test_nothing_to_keep_adds_nothing(db):
    assert keep_no_shows(db, [], utc_now()) == 0


def test_only_the_orders_that_lose_their_phone_are_kept(db):
    """Kept by the day in Israel: half past midnight there is the day before in
    UTC, which would end the ninety days a day early."""
    shop = Shop(db)
    day = israel_day_start(israel_today() - RECENT)
    times = {"slot_start": day, "slot_end": day + timedelta(minutes=30)}
    leaving = owner_no_show(db, shop, customer_phone=PHONE_STORED, **times)
    owner_no_show(db, shop, customer_phone=OTHER_PHONE, **times)
    blank = owner_no_show(db, shop, customer_phone="", **times)
    assert keep_no_shows(db, [leaving.id, blank.id], utc_now()) == 1
    db.commit()
    row = db.query(ProductOrderNoShowTombstone).one()
    assert (row.phone_hash, row.closed_at) == (phone_hash(PHONE_STORED), day)


def test_a_day_order_counts_from_its_agreed_hour(db):
    """Its slot is a whole day; the ninety days run from the hour agreed on."""
    shop, now = Shop(db), utc_now()
    order = owner_no_show(db, shop, customer_phone=PHONE_STORED)
    start = now - NO_SHOW_WINDOW - timedelta(hours=3)
    order.slot_start, order.slot_end = start, start + timedelta(hours=8)
    order.handover_start, order.handover_end = start, start + timedelta(hours=1)
    db.commit()
    assert phone_no_shows(db, PHONE_STORED, now) == 0
    order.handover_start = order.handover_end = None
    db.commit()
    assert phone_no_shows(db, PHONE_STORED, now) == 1
