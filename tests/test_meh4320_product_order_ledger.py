"""MEH-4320 — a product order handed over counts in the billing ledger.

Nothing is charged (billing is off). These tests pin what is COUNTED:
  - an order the business marks handed writes one `product_order` row, with
    the fee the price list asks on the goods total (the delivery fee is not
    part of it);
  - the total is the one the business confirmed, or the buyer's estimate
    when the business never set one;
  - a no-show writes no row;
  - a ledger failure never fails the handover.
"""

from datetime import timedelta

import pytest

from app.models.billing import BillableEvent
from app.pricing import booking_fee_agorot
from app.services import billing_ledger
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

# The order routes answer 404 while the feature flag is off.
pytestmark = pytest.mark.usefixtures("flag_on")


def _hand_over(client, shop, order, code="4821"):
    return client.post(
        f"/producers/me/product-orders/{order.id}/handed",
        json={"pickup_code": code},
        headers=shop.headers,
    )


def _rows(db):
    db.expire_all()
    return db.query(BillableEvent).all()


def test_a_handed_order_counts_once_on_its_confirmed_goods_total(client, db):
    shop = Shop(db)
    order = stored_order(
        db,
        shop,
        "ready",
        pickup_code="4821",
        estimated_total_agorot=7000,
        final_total_agorot=8000,
        delivery_fee_agorot=3000,
    )
    assert _hand_over(client, shop, order).status_code == 200
    rows = _rows(db)
    assert [(r.kind, r.source_id, r.producer_id) for r in rows] == [
        ("product_order", order.id, shop.producer.id)
    ]
    row = rows[0]
    assert (row.quantity, row.base_amount_agorot, row.status) == (1, 8000, "counted")
    assert row.fee_agorot == booking_fee_agorot(8000) == 400


def test_an_order_without_a_confirmed_total_counts_on_the_estimate(client, db):
    shop = Shop(db)
    order = stored_order(
        db, shop, "ready", pickup_code="4821", estimated_total_agorot=5600
    )
    assert _hand_over(client, shop, order).status_code == 200
    (row,) = _rows(db)
    assert (row.base_amount_agorot, row.fee_agorot) == (5600, 280)


def test_a_wrong_code_and_a_no_show_write_no_row(client, db):
    shop = Shop(db)
    order = stored_order(db, shop, "ready", pickup_code="4821")
    assert _hand_over(client, shop, order, code="0000").status_code == 409
    past = utc_now() - timedelta(hours=3)
    gone = stored_order(
        db,
        shop,
        "ready",
        pickup_code="1111",
        slot_start=past - timedelta(hours=1),
        slot_end=past,
    )
    res = client.post(
        f"/producers/me/product-orders/{gone.id}/no-show",
        json={},
        headers=shop.headers,
    )
    assert (res.status_code, res.json()["status"]) == (200, "no_show")
    assert _rows(db) == []


def test_a_ledger_failure_does_not_fail_the_handover(client, db, monkeypatch):
    def broken():
        raise RuntimeError("price list unavailable")

    monkeypatch.setattr(billing_ledger, "current_price_list", broken)
    shop = Shop(db)
    order = stored_order(db, shop, "ready", pickup_code="4821")
    res = _hand_over(client, shop, order)
    assert (res.status_code, res.json()["status"]) == (200, "handed")
    assert _rows(db) == []
