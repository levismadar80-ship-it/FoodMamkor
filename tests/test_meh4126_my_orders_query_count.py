"""
Module:   test_meh4126_my_orders_query_count
Purpose:  «ההזמנות שלי» (`GET /users/me/product-orders`) reads a fixed number
          of SELECTs however many orders she has, and each row still says
          what the one-order helpers say about it.
Related:  backend/app/services/product_order_views.py (buyer_views),
          backend/app/routers/product_order_buyer.py (list_own_orders),
          backend/app/services/mcp_customer_orders.py (tool_list_my_orders)
History:  MEH-4126 (creation). The count check is shape-free, as in
          tests/test_meh0000_group_buys_query_count.py: one round of orders
          must cost the same SELECTs as four rounds, so any per-row read,
          today's or a future one, turns it red.
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

import uuid
from contextlib import contextmanager
from datetime import timedelta

from sqlalchemy import event

from app.database import engine
from app.models.catalog import ProducerLocation
from app.models.product_orders import ProductOrderEvent, ProductOrderItem
from app.services import product_order_views as views
from app.services.product_order_actions import buyer_can_cancel, cutoff_hours
from app.services.product_order_menu import seller_id_number
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_user
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

LIST = "/users/me/product-orders"
PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/meh4126.jpg"


@contextmanager
def _count_selects():
    seen: list[str] = []

    def _capture(conn, cursor, statement, *_rest):
        if statement.lstrip().upper().startswith("SELECT"):
            seen.append(statement)

    event.listen(engine, "before_cursor_execute", _capture)
    try:
        yield seen
    finally:
        event.remove(engine, "before_cursor_execute", _capture)


def _shop(db, approved: bool):
    shop = Shop(db, home=False)
    shop.producer.images = [PHOTO]
    # A handed order gets a review link only for a live business.
    shop.producer.status = "approved" if approved else "pending"
    db.add(
        ProducerLocation(
            producer_id=shop.producer.id,
            kind="branch",
            is_primary=True,
            address="הראשי 9",
            city="חיפה",
            location_precision="exact",
        )
    )
    point = ProducerLocation(
        producer_id=shop.producer.id, kind="market_stand", city="חדרה"
    )
    db.add(point)
    db.commit()
    return shop, point


def _order(db, shop, status, buyer, **over):
    order = stored_order(db, shop, status, user_id=buyer.id, **over)
    db.add(
        ProductOrderItem(
            order_id=order.id,
            product_id=shop.bread.id,
            name="חלה",
            unit_price_agorot=2800,
            qty=2,
        )
    )
    db.commit()
    return order


def _round(db, shops, buyer):
    """One order in each state that takes its own branch in buyer_view, at
    every shop: pending, confirmed at the primary, confirmed at a pickup
    point, declined with the business's note, and handed (review link)."""
    for shop, point in shops:
        _order(db, shop, "pending", buyer)
        _order(db, shop, "confirmed", buyer)
        _order(db, shop, "confirmed", buyer, pickup_location_id=point.id)
        declined = _order(
            db, shop, "declined", buyer, closed_at=utc_now() - timedelta(hours=1)
        )
        db.add(
            ProductOrderEvent(
                order_id=declined.id,
                from_status="pending",
                to_status="declined",
                actor="business",
                note=f"אזל {uuid.uuid4().hex[:4]}",
            )
        )
        _order(
            db,
            shop,
            "handed",
            buyer,
            handed_at=utc_now() - timedelta(hours=2),
            closed_at=utc_now() - timedelta(hours=2),
        )
    db.commit()


def _selects_for(client, db, rounds: int, shops: int = 2) -> tuple[int, list]:
    buyer = make_user(db, email=f"q4126{uuid.uuid4().hex[:6]}@example.com")
    made = [_shop(db, approved=n == 0) for n in range(shops)]
    for _ in range(rounds):
        _round(db, made, buyer)
    headers = auth_header(buyer)
    client.get(LIST, headers=headers)  # warm the auth path once
    with _count_selects() as seen:
        res = client.get(LIST, headers=headers)
    assert res.status_code == 200, res.text
    rows = res.json()["orders"]
    assert len(rows) == rounds * shops * 5
    return len(seen), rows


def test_the_list_costs_the_same_selects_for_one_round_and_for_four(
    client, db, flag_on
):
    one, _ = _selects_for(client, db, 1)
    four, _ = _selects_for(client, db, 4)
    assert four == one, f"10 orders → {one} SELECTs, 40 orders → {four}"


def test_the_list_costs_the_same_selects_for_two_businesses_and_for_five(
    client, db, flag_on
):
    """A read per business (not per order) would pass the test above."""
    two, _ = _selects_for(client, db, 1, shops=2)
    five, _ = _selects_for(client, db, 1, shops=5)
    assert five == two, f"2 businesses → {two} SELECTs, 5 businesses → {five}"


def test_each_row_says_what_the_one_order_helpers_say(client, db, flag_on):
    _, rows = _selects_for(client, db, 1)
    from app.models.product_orders import ProductOrder

    db.expire_all()
    by_id = {
        str(o.id): o
        for o in db.query(ProductOrder).filter(
            ProductOrder.id.in_([uuid.UUID(r["id"]) for r in rows])
        )
    }
    # newest first, as before
    created = [by_id[r["id"]].created_at for r in rows]
    assert created == sorted(created, reverse=True)
    seen_note = seen_point = seen_review = 0
    addresses: dict[str | None, int] = {}
    for row in rows:
        order = by_id[row["id"]]
        assert row["pickup_address"] == views.pickup_address(db, order)
        assert row["business_note"] == views.business_note(db, order)
        assert row["seller_id_number"] == seller_id_number(db, order.producer_id)
        assert row["can_cancel"] == buyer_can_cancel(
            order, cutoff_hours(db, order), utc_now()
        )
        assert row["producer_name"] == order.producer.name
        assert row["producer_image_url"] == PHOTO
        expected_review = views.review_url(order.producer, order)
        assert (row["review_url"] is None) == (expected_review is None)
        if expected_review:
            assert (
                row["review_url"].split("?rt=")[0] == expected_review.split("?rt=")[0]
            )
            seen_review += 1
        assert [i["name"] for i in row["items"]] == ["חלה"]
        if row["business_note"] is not None:
            assert row["business_note"].startswith("אזל ")
            seen_note += 1
        seen_point += row["pickup_address"] == "חדרה"
        addresses[row["pickup_address"]] = addresses.get(row["pickup_address"], 0) + 1
    # Each branch was really exercised, not vacuously equal: per shop one order
    # at the primary, one at the point, three with no pickup address yet.
    assert (seen_note, seen_point, seen_review) == (2, 2, 1)
    assert addresses == {"הראשי 9, חיפה": 2, "חדרה": 2, None: 6}
