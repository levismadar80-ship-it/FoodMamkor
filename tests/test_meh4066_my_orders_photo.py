"""
Module:   test_meh4066_my_orders_photo
Purpose:  Each of the three lists behind «ההזמנות שלי» carries the business's
          first photo (`producer_image_url`), so the row can show it, and null
          when the business has none — product orders, group buys, bags.
Related:  backend/app/services/product_order_views.py (buyer_view),
          backend/app/routers/group_buy_mine.py,
          backend/app/services/rescue_reads.py (_history_row)
History:  MEH-4066 (creation)
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

from datetime import timedelta

from app.models.models import GroupBuyCommit, RescueOrder
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_user
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401
from test_group_buys_api import _make_group_buy, _producer_user
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/first.jpg"


def _photos(db, producer, images):
    producer.images = images
    db.commit()


def test_product_order_row_carries_the_first_photo(client, db, flag_on):
    shop_ = Shop(db)
    # A blank first entry is skipped, as on every card (first_image, MEH-3894).
    _photos(db, shop_.producer, ["  ", PHOTO, "https://x/second.jpg"])
    buyer = make_user(db, email="photo4066a@example.com")
    stored_order(db, shop_, "pending", user_id=buyer.id)
    (row,) = client.get(
        "/users/me/product-orders", headers=auth_header(buyer)
    ).json()["orders"]
    assert row["producer_image_url"] == PHOTO


def test_product_order_row_without_photos_is_null(client, db, flag_on):
    shop_ = Shop(db)
    _photos(db, shop_.producer, [])
    buyer = make_user(db, email="photo4066b@example.com")
    stored_order(db, shop_, "pending", user_id=buyer.id)
    (row,) = client.get(
        "/users/me/product-orders", headers=auth_header(buyer)
    ).json()["orders"]
    assert row["producer_image_url"] is None


def test_group_buy_row_carries_the_business_photo(client, db):
    producer, _ = _producer_user(db, email="photo4066owner@example.com")
    _photos(db, producer, [PHOTO])
    me = make_user(db, email="photo4066c@example.com")
    gb = _make_group_buy(db, producer)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=me.id, quantity=1))
    db.commit()
    (row,) = client.get("/users/me/group-buys", headers=auth_header(me)).json()[
        "group_buys"
    ]
    assert row["producer_image_url"] == PHOTO


def test_bag_row_carries_the_business_photo(client, db, shop, rescue_on):
    producer = shop["location"].producer
    _photos(db, producer, [PHOTO])
    buyer = make_user(db, email="photo4066d@example.com")
    offer = _seed_offer(db, shop["location"], date=israel_today() - timedelta(days=1))
    db.add(
        RescueOrder(
            offer_id=offer.id, user_id=buyer.id, qty=1, pickup_code="4066", status="handed"
        )
    )
    db.commit()
    (row,) = client.get("/rescue/orders/history", headers=auth_header(buyer)).json()
    assert row["producer_image_url"] == PHOTO
