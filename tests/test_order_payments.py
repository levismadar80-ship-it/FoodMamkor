"""A business's payment log on an order: a deposit, then the balance
(Refs MEH-3962, after Cake it). POST / DELETE
/producers/me/product-orders/{id}/payments, owner or order staff.

The sum decides the «שולם» mark: paid in full sets paid_at, a delete that
leaves less than the price clears it.
"""

from datetime import timedelta
from typing import get_args
from uuid import uuid4

from app.models.product_order_payments import (
    MAX_PAYMENTS_PER_ORDER,
    PAYMENT_METHODS,
    ProductOrderPayment,
)
from app.schemas.product_order_payments import PaymentMethod
from app.schemas.schemas import PAYMENT_METHODS as PAGE_METHODS
from app.services.product_order_views import buyer_view
from app.utils.clock import israel_today
from tests import test_meh3263_order_route as route
from tests import test_producer_staff as staff
from tests._test_meh3263_order_route__common import Shop, stored_order
from tests.conftest import auth_header

flag_on = route.flag_on
mails = staff.mails

ORDERS = "/producers/me/product-orders"


def _pay(client, shop, order, amount, headers=None, **more):
    return client.post(
        f"{ORDERS}/{order.id}/payments",
        json={"amount_agorot": amount, "method": "bit", **more},
        headers=headers or shop.headers,
    )


def test_the_methods_are_the_pages_methods():
    assert PAYMENT_METHODS == PAGE_METHODS
    assert get_args(PaymentMethod) == PAYMENT_METHODS


def test_today_and_an_earlier_day_are_taken(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=90000)
    today = israel_today()
    for day in (today, today - timedelta(days=3)):
        res = _pay(client, shop, order, 1000, paid_on=day.isoformat())
        assert res.status_code == 200, res.text
    days = [p["paid_on"] for p in res.json()["payments"]]
    assert days == [(today - timedelta(days=3)).isoformat(), today.isoformat()]


def test_a_payment_sent_again_is_logged_once(client, db, flag_on):
    """The first answer got lost, so the same form is sent again: the deposit
    is one, and the order is not marked paid."""
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=30000)
    key = str(uuid4())
    for _ in range(2):
        res = _pay(client, shop, order, 15000, idempotency_key=key)
        assert res.status_code == 200, res.text
        assert res.json()["paid_agorot"] == 15000
        assert res.json()["paid_at"] is None
    # Another form (another key), and an older browser with no key, are payments
    # of their own.
    _pay(client, shop, order, 1000, idempotency_key=str(uuid4()))
    assert _pay(client, shop, order, 1000).json()["paid_agorot"] == 17000


def test_the_key_of_one_order_says_nothing_on_another(client, db, flag_on):
    shop = Shop(db)
    key = str(uuid4())
    for _ in range(2):
        order = stored_order(db, shop, "confirmed", estimated_total_agorot=30000)
        res = _pay(client, shop, order, 1000, idempotency_key=key)
        assert res.json()["paid_agorot"] == 1000


def test_the_buyer_never_sees_the_log(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    _pay(client, shop, order, 1000)
    db.refresh(order)
    view = buyer_view(db, order)
    assert "payments" not in view and "paid_agorot" not in view


def test_a_hand_mark_keeps_its_time(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=5000)
    marked = client.post(
        f"{ORDERS}/{order.id}/paid", json={"paid": True}, headers=shop.headers
    ).json()["paid_at"]
    assert _pay(client, shop, order, 5000).json()["paid_at"] == marked


def test_a_deposit_then_the_balance_marks_it_paid(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(
        db, shop, "confirmed", estimated_total_agorot=30000, delivery_fee_agorot=2000
    )
    res = _pay(client, shop, order, 10000)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["paid_agorot"] == 10000
    assert body["paid_at"] is None and body["owed"] is True
    assert body["payments"][0]["paid_on"] == israel_today().isoformat()

    res = _pay(client, shop, order, 22000, method="cash")
    body = res.json()
    assert body["paid_agorot"] == 32000
    assert body["paid_at"] is not None and body["owed"] is False
    assert [p["method"] for p in body["payments"]] == ["bit", "cash"]


def test_the_final_price_is_what_counts(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(
        db, shop, "confirmed", estimated_total_agorot=5000, final_total_agorot=6000
    )
    assert _pay(client, shop, order, 5000).json()["paid_at"] is None
    assert _pay(client, shop, order, 1000).json()["paid_at"] is not None


def test_deleting_below_the_price_clears_the_mark(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=5000)
    deposit = _pay(client, shop, order, 2000).json()["payments"][0]["id"]
    assert _pay(client, shop, order, 3000).json()["paid_at"] is not None

    res = client.delete(f"{ORDERS}/{order.id}/payments/{deposit}", headers=shop.headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["paid_agorot"] == 3000 and body["paid_at"] is None
    assert db.query(ProductOrderPayment).count() == 1


def test_a_pending_order_takes_no_payment(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "pending")
    assert _pay(client, shop, order, 1000).status_code == 409


def test_a_future_day_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    later = (israel_today() + timedelta(days=1)).isoformat()
    res = _pay(client, shop, order, 1000, paid_on=later)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "order_payment_future_day"


def test_a_bad_amount_or_method_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    assert _pay(client, shop, order, 0).status_code == 422
    res = client.post(
        f"{ORDERS}/{order.id}/payments",
        json={"amount_agorot": 100, "method": "crypto"},
        headers=shop.headers,
    )
    assert res.status_code == 422


def test_an_order_holds_at_most_the_cap(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", estimated_total_agorot=10_000_000)
    for _ in range(MAX_PAYMENTS_PER_ORDER - 2):
        db.add(
            ProductOrderPayment(
                order_id=order.id,
                amount_agorot=1,
                method="cash",
                paid_on=israel_today(),
            )
        )
    db.commit()
    assert _pay(client, shop, order, 100).status_code == 200  # the 19th
    assert _pay(client, shop, order, 100).status_code == 200  # the 20th
    res = _pay(client, shop, order, 100)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_payments_too_many"


def test_another_business_gets_a_404(client, db, flag_on):
    shop, other = Shop(db), Shop(db)
    order = stored_order(db, shop, "confirmed")
    assert _pay(client, other, order, 1000).status_code == 404
    mine = _pay(client, shop, order, 1000).json()["payments"][0]["id"]
    res = client.delete(f"{ORDERS}/{order.id}/payments/{mine}", headers=other.headers)
    assert res.status_code == 404
    assert db.query(ProductOrderPayment).count() == 1


def test_a_payment_of_another_order_is_not_found(client, db, flag_on):
    shop = Shop(db)
    first = stored_order(db, shop, "confirmed")
    second = stored_order(db, shop, "confirmed")
    paid = _pay(client, shop, first, 1000).json()["payments"][0]["id"]
    res = client.delete(f"{ORDERS}/{second.id}/payments/{paid}", headers=shop.headers)
    assert res.status_code == 404


def test_order_staff_can_log_a_payment(client, db, flag_on, mails):
    shop = Shop(db)
    order = stored_order(db, shop, "ready")
    person = staff._staff(client, db, shop, mails)
    res = _pay(client, shop, order, 1000, headers=auth_header(person))
    assert res.status_code == 200, res.text
    row = db.query(ProductOrderPayment).one()
    assert row.created_by == person.id


def test_the_list_carries_each_orders_log(client, db, flag_on, monkeypatch):
    """One query for the page's logs, not one per order."""
    from app.services import product_order_views as views_mod

    shop = Shop(db)
    orders = [stored_order(db, shop, "confirmed") for _ in range(3)]
    _pay(client, shop, orders[0], 1200)
    monkeypatch.setattr(
        views_mod,
        "payments_by_order",
        lambda *a, **k: (_ for _ in ()).throw(AssertionError("per-order read")),
    )
    res = client.get(f"{ORDERS}?limit=50", headers=shop.headers)
    assert res.status_code == 200, res.text
    got = {o["id"]: o for o in res.json()["orders"]}
    assert got[str(orders[0].id)]["paid_agorot"] == 1200
    assert got[str(orders[1].id)]["payments"] == []
