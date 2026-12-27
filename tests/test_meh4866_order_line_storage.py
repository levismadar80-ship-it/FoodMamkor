"""
Module:   test_meh4866_order_line_storage
Purpose:  On the buyer's view of a handed order, each line carries its
          product's «אחסון ותוקף» as the owner wrote it today; before the
          handover, for a line with no product or no text, and in the owner's
          own list, it is null.
Related:  backend/app/services/product_order_views.py (_lines_with_storage)
History:  MEH-4866 (creation)
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

from app.models.product_orders import ProductOrderItem
from tests.conftest import auth_header, make_user
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

FROZEN = "לשמור בהקפאה, לא מתקלקל"


def _line(order, product=None, name="חלה"):
    return ProductOrderItem(
        order_id=order.id,
        product_id=product.id if product is not None else None,
        name=name,
        unit_price_agorot=2800,
        qty=1,
    )


def _setup(db, status, email):
    shop = Shop(db)
    shop.bread.storage_info = f"  {FROZEN}  "
    shop.cheese.storage_info = "   "  # blank counts as none
    buyer = make_user(db, email=email)
    order = stored_order(db, shop, status=status, user_id=buyer.id)
    db.add_all(
        [
            _line(order, shop.bread, "חלה"),
            _line(order, shop.cheese, "גבינה"),
            _line(order, shop.wine, "יין"),  # no storage text
            _line(order, None, "עוגה מיוחדת"),  # a free line
        ]
    )
    db.commit()
    return shop, buyer


def _buyer_lines(client, buyer):
    (row,) = client.get("/users/me/product-orders", headers=auth_header(buyer)).json()["orders"]
    return {line["name"]: line["storage_info"] for line in row["items"]}


def test_a_handed_order_shows_each_products_storage(client, db, flag_on):
    _, buyer = _setup(db, "handed", "storage4866a@example.com")
    assert _buyer_lines(client, buyer) == {
        "חלה": FROZEN,
        "גבינה": None,
        "יין": None,
        "עוגה מיוחדת": None,
    }


def test_before_the_handover_there_is_none(client, db, flag_on):
    _, buyer = _setup(db, "confirmed", "storage4866b@example.com")
    assert set(_buyer_lines(client, buyer).values()) == {None}


def test_the_owner_list_carries_none(client, db, flag_on):
    shop, _ = _setup(db, "handed", "storage4866c@example.com")
    (order,) = client.get("/producers/me/product-orders", headers=shop.headers).json()["orders"]
    assert {line["storage_info"] for line in order["items"]} == {None}
