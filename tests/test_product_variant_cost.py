"""What one option of a product costs the business (Sapir, 27/12/2026).

Hers alone: she fills it, she reads it back, an order copies it, and neither
the public page, the order menu nor the admin's editor ever carries it. A save
from a client that doesn't know the field leaves the stored cost alone.
"""

import pytest
from sqlalchemy.exc import IntegrityError

from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    slot_of,
    valid_order_payload,
)
from app.models.catalog import ProductVariant
from app.models.product_orders import ProductOrderItem
from tests.conftest import auth_header, make_user

SMALL = {"name": "קטנה", "price_agorot": 2000, "in_stock": True}


def _save(client, shop, rows, headers=None, **extra):
    return client.put(
        f"/products/{shop.bread.id}/variants",
        json={"variants": rows, **extra},
        headers=headers or shop.headers,
    )


def _saved(client, shop, rows, **extra):
    res = _save(client, shop, rows, **extra)
    assert res.status_code == 200, res.text
    return res.json()["variants"]


def _stored(db, shop):
    db.expire_all()
    return db.query(ProductVariant).filter_by(product_id=shop.bread.id).one()


def test_the_owner_fills_reads_and_clears_it(client, db, flag_on):
    shop = Shop(db)
    [row] = _saved(client, shop, [{**SMALL, "cost_agorot": 1250}])
    assert row["cost_agorot"] == 1250
    mine = client.get("/producers/me/products", headers=shop.headers).json()
    bread = next(p for p in mine if p["id"] == str(shop.bread.id))
    assert bread["variants"][0]["cost_agorot"] == 1250
    [row] = _saved(client, shop, [{**SMALL, "id": row["id"], "cost_agorot": None}])
    assert row["cost_agorot"] is None


def test_a_save_that_leaves_it_out_keeps_it(client, db, flag_on):
    shop = Shop(db)
    [row] = _saved(client, shop, [{**SMALL, "cost_agorot": 1250}])
    # A page opened before the field existed: neither its rows nor what it was
    # opened with name the cost, and that is not somebody else's edit.
    old = {k: row[k] for k in ("id", "name", "price_agorot", "in_stock")}
    [row] = _saved(
        client, shop, [{**old, "price_agorot": 2500}], seen={"variants": [old]}
    )
    assert (row["price_agorot"], row["cost_agorot"]) == (2500, 1250)


def test_two_open_forms_do_not_overwrite_a_cost(client, db, flag_on):
    shop = Shop(db)
    opened = _saved(client, shop, [{**SMALL, "cost_agorot": 1000}])
    mine = {**SMALL, "id": opened[0]["id"], "cost_agorot": 1000}
    seen = {"variants": opened}
    _saved(client, shop, [{**mine, "cost_agorot": 1100}], seen=seen)
    res = _save(client, shop, [{**mine, "cost_agorot": 1200}], seen=seen)
    assert res.status_code == 409
    assert _stored(db, shop).cost_agorot == 1100


def test_the_admin_neither_reads_nor_changes_it(client, db, flag_on):
    shop = Shop(db)
    [row] = _saved(client, shop, [{**SMALL, "cost_agorot": 1250}])
    admin = auth_header(make_user(db, role="admin"))
    body = {**SMALL, "id": row["id"], "cost_agorot": 5}
    res = _save(client, shop, [body], headers=admin)
    assert res.status_code == 200, res.text
    assert res.json()["variants"][0]["cost_agorot"] is None
    assert _stored(db, shop).cost_agorot == 1250


def test_no_public_read_carries_it(client, db, flag_on):
    shop = Shop(db)
    _saved(client, shop, [{**SMALL, "cost_agorot": 1250}])
    for url in (f"/producers/{shop.id}", f"/producers/{shop.id}/order-menu"):
        res = client.get(url)
        assert res.status_code == 200, res.text
        assert "קטנה" in res.text, "control: the option itself is on the page"
        assert "cost_agorot" not in res.text


def test_an_order_copies_it_and_shows_what_was_earned(client, db, flag_on, sent):
    shop = Shop(db)
    shop.bread.cost_materials_agorot = 9900  # the product's own: never used here
    db.commit()
    [row] = _saved(client, shop, [{**SMALL, "cost_agorot": 1250}])
    items = [{"product_id": str(shop.bread.id), "variant_id": row["id"], "qty": 2}]
    slot = slot_of(client, shop)
    body = valid_order_payload(shop, slot, code_for(client, shop, sent), items=items)
    res = client.post("/product-orders", json=body)
    assert res.status_code == 201, res.text
    line = db.query(ProductOrderItem).filter_by(order_id=res.json()["id"]).one()
    assert (line.unit_materials_agorot, line.unit_labour_agorot) == (1250, None)
    orders = client.get("/producers/me/product-orders", headers=shop.headers).json()["orders"]
    margin = next(o for o in orders if o["id"] == res.json()["id"])["margin"]
    assert margin["left_agorot"] == 2 * (2000 - 1250)


@pytest.mark.parametrize("cost", [-1, 1_000_001])
def test_out_of_range_is_refused(client, db, flag_on, cost):
    shop = Shop(db)
    assert _save(client, shop, [{**SMALL, "cost_agorot": cost}]).status_code == 422
    db.add(ProductVariant(product_id=shop.bread.id, name="ענקית", cost_agorot=cost))
    with pytest.raises(IntegrityError, match="product_variants_cost_check"):
        db.commit()
    db.rollback()
