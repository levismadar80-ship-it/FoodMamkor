"""
Module:   test_repeat_customer_new_order_email
Purpose:  The business's «הזמנה חדשה» email names a returning customer, with
          the same words and the same count as the «לקוח חוזר» tag on the
          order card (product_order_customers): nothing on a first order, the
          count on a second and later one.
Related:  backend/app/services/product_order_customers.py (orders_so_far),
          backend/app/services/product_order_outbox.py (_business_text)
History:  Refs MEH-3962 (21/12/2026: repeat order shown in the new-order email,
          instead of a second email; Sapir «תשלב נכון וחכם עם מה שכבר קיים»)
"""

from datetime import timedelta

from tests.conftest import make_producer
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import Wire, due_order, owe_now
from app.services import product_order_outbox as outbox

FIRST_LINE = "\nלקוח: דנה לוי\nטלפון: "


def _new_order_email(db, monkeypatch, order):
    wire = Wire(monkeypatch)
    owe_now(db, order, "new_order", "email")
    outbox.dispatch_due(db)
    return wire.mail[0][2]


def test_a_first_order_has_no_tag(db, monkeypatch):
    shop = Shop(db)
    body = _new_order_email(db, monkeypatch, due_order(db, shop))
    assert FIRST_LINE in body
    assert "לקוח חוזר" not in body


def test_a_second_order_says_two_orders(db, monkeypatch):
    shop = Shop(db)
    due_order(db, shop, "handed")
    body = _new_order_email(db, monkeypatch, due_order(db, shop))
    assert "\nלקוח: דנה לוי (לקוח חוזר · שתי הזמנות)\nטלפון: " in body


def test_a_fourth_order_says_the_number(db, monkeypatch):
    shop = Shop(db)
    for status in ("handed", "confirmed", "no_show"):
        due_order(db, shop, status)
    body = _new_order_email(db, monkeypatch, due_order(db, shop))
    assert "(לקוח חוזר · 4 הזמנות)" in body


def test_orders_the_business_never_took_do_not_count(db, monkeypatch):
    shop = Shop(db)
    for status in ("declined", "expired", "cancelled"):
        due_order(db, shop, status)
    body = _new_order_email(db, monkeypatch, due_order(db, shop))
    assert "לקוח חוזר" not in body


def test_another_phone_or_another_business_does_not_count(db, monkeypatch):
    shop = Shop(db)
    due_order(db, shop, "handed", customer_phone="972541111111")
    other = make_producer(db, name="מאפייה אחרת")
    due_order(db, shop, "handed", producer_id=other.id)
    body = _new_order_email(db, monkeypatch, due_order(db, shop))
    assert "לקוח חוזר" not in body


def test_a_later_order_does_not_count_when_the_email_goes_out_late(db, monkeypatch):
    shop = Shop(db)
    first = due_order(db, shop)
    later = due_order(db, shop, "pending")
    later.created_at = first.created_at + timedelta(minutes=5)
    db.commit()
    body = _new_order_email(db, monkeypatch, first)
    assert "לקוח חוזר" not in body
