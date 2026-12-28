"""MEH-4320 — a product order handed over counts in the billing ledger.

Nothing is charged (billing is off). These tests pin what is COUNTED:
  - an order the business marks handed writes one `product_order` row, with
    the fee the price list asks on the goods total (the delivery fee is not
    part of it);
  - the total is the one the business confirmed, or the buyer's estimate
    when the business never set one;
  - a no-show, a decline, a cancel and a second handover write no row;
  - an order the business entered itself (`source="owner"`) is not counted;
  - the month line never counts an order twice: one in the ledger is left
    out of the separate product-order fields, which still hold the orders
    handed before MEH-4320.
  - a ledger failure never fails the handover.
"""

from datetime import timedelta

import pytest

from app import pricing
from app.models.billing import BillableEvent, BusinessBilling
from app.pricing import booking_fee_agorot
from app.services import billing_ledger, billing_summary, freshness_month_numbers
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


def test_a_business_with_closed_paid_tools_still_pays_the_commission_on_a_product_order(
    client, db, monkeypatch
):
    """MEH-3180: business terms §4 «unpaid» and the price page say so. A closed state
    stops new paid sign-ups and group buys, never product orders."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")
    shop = Shop(db)
    db.add(BusinessBilling(producer_id=shop.producer.id, state="unpaid"))
    db.commit()
    order = stored_order(db, shop, "ready", pickup_code="4821", final_total_agorot=8000)
    assert _hand_over(client, shop, order).status_code == 200
    assert [(r.kind, r.fee_agorot) for r in _rows(db)] == [
        ("product_order", booking_fee_agorot(8000))
    ]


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
    def broken(*_args):
        raise RuntimeError("price list unavailable")

    monkeypatch.setattr(billing_ledger.billing_track, "price_list_for", broken)
    shop = Shop(db)
    order = stored_order(db, shop, "ready", pickup_code="4821")
    res = _hand_over(client, shop, order)
    assert (res.status_code, res.json()["status"]) == (200, "handed")
    assert _rows(db) == []


def test_an_order_the_business_entered_itself_is_not_counted(client, db):
    shop = Shop(db)
    order = stored_order(db, shop, "ready", pickup_code="4821", source="owner")
    assert _hand_over(client, shop, order).status_code == 200
    assert _rows(db) == []


def test_decline_cancel_and_a_second_handover_add_no_row(client, db):
    shop = Shop(db)
    base = "/producers/me/product-orders"
    pending = stored_order(db, shop, "pending")
    confirmed = stored_order(db, shop, "confirmed", pickup_code="2222")
    for order, move in ((pending, "decline"), (confirmed, "cancel")):
        res = client.post(f"{base}/{order.id}/{move}", json={}, headers=shop.headers)
        assert res.status_code == 200, res.text
    assert _rows(db) == []
    handed = stored_order(db, shop, "ready", pickup_code="4821")
    assert _hand_over(client, shop, handed).status_code == 200
    assert _hand_over(client, shop, handed).status_code == 409
    assert len(_rows(db)) == 1


def test_the_month_line_counts_each_order_once(client, db):
    shop = Shop(db)
    month = billing_summary.Month.current()  # the Israel month, as the route
    old = stored_order(db, shop, "handed", handed_at=utc_now().replace(tzinfo=None))
    new = stored_order(db, shop, "ready", pickup_code="4821", final_total_agorot=8000)
    assert _hand_over(client, shop, new).status_code == 200
    res = client.get(
        f"/producers/me/billing/summary?month={month.year}-{month.month:02d}",
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    body = res.json()
    # The new order through the ledger, the old one (no row) apart.
    assert (body["bookings"], body["value_agorot"]) == (1, 8000)
    assert (body["product_orders"], body["product_orders_value_agorot"]) == (
        1,
        int(old.estimated_total_agorot),
    )
    numbers = freshness_month_numbers.month_numbers(db, shop.producer.id, month)
    assert (numbers["bookings"], numbers["value_agorot"]) == (2, 8000 + 5600)
