"""
Module:   test_meh4518_order_line_photo
Purpose:  Each order line carries its product's photo (`image_url`) for the
          40px thumbnail on the owner's order card, and null for a line with
          no product (a free line, or a product deleted since), for a product
          with no photo, and for a non-https URL.
Related:  backend/app/services/product_order_views.py (_line_image)
History:  MEH-4518 (creation)
"""

# ruff: noqa: F811 — fixtures reused from other test modules are injected by name.

from app.models.product_orders import ProductOrderItem
from tests.conftest import auth_header, make_user
from _test_meh3263_order_route__common import Shop, flag_on, stored_order  # noqa: F401

PHOTO = "https://res.cloudinary.com/demo/image/upload/v1/challah.jpg"


def _line(order, product=None, name="חלה"):
    return ProductOrderItem(
        order_id=order.id,
        product_id=product.id if product is not None else None,
        name=name,
        unit_price_agorot=2800,
        qty=1,
    )


def _lines(client, shop):
    (order,) = client.get("/producers/me/product-orders", headers=shop.headers).json()["orders"]
    return {line["name"]: line["image_url"] for line in order["items"]}


def test_each_line_carries_its_product_photo_or_null(client, db, flag_on):
    shop = Shop(db)
    shop.bread.image_url = PHOTO
    shop.cheese.image_url = "http://insecure.example/cheese.jpg"
    order = stored_order(db, shop)
    db.add_all(
        [
            _line(order, shop.bread, "חלה"),
            _line(order, shop.cheese, "גבינה"),
            _line(order, shop.wine, "יין"),  # no photo
            _line(order, None, "עוגה מיוחדת"),  # a free line
        ]
    )
    db.commit()
    assert _lines(client, shop) == {
        "חלה": PHOTO,
        "גבינה": None,
        "יין": None,
        "עוגה מיוחדת": None,
    }


def test_the_photo_is_the_products_current_one(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop)
    db.add(_line(order, shop.bread))
    db.commit()
    assert _lines(client, shop) == {"חלה": None}
    shop.bread.image_url = PHOTO
    db.commit()
    assert _lines(client, shop) == {"חלה": PHOTO}


def test_the_buyer_sees_the_same_photo(client, db, flag_on):
    shop = Shop(db)
    shop.bread.image_url = PHOTO
    buyer = make_user(db, email="photo4518@example.com")
    order = stored_order(db, shop, user_id=buyer.id)
    db.add_all([_line(order, shop.bread), _line(order, None, "עוגה מיוחדת")])
    db.commit()
    (row,) = client.get("/users/me/product-orders", headers=auth_header(buyer)).json()["orders"]
    assert {line["name"]: line["image_url"] for line in row["items"]} == {"חלה": PHOTO, "עוגה מיוחדת": None}
