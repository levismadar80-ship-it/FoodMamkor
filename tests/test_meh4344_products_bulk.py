"""
Module:   test_meh4344_products_bulk
Purpose:  PATCH /producers/me/products/ordering changes many of the owner's
          own products in one call («בחירת כמה»): only her own non-draft
          products (any other id → 404, nothing written), a product with no
          price is not opened and comes back in `needs_price`, omitted fields
          are kept, and a call with no change is refused.
Related:  backend/app/routers/product_order_offer.py (patch_products_ordering)
History:  MEH-4344 (creation)
"""

from app.models.models import Product
from tests.conftest import auth_header, make_user
from tests.test_meh3262_order_windows import _owner, flag_on  # noqa: F401

URL = "/producers/me/products/ordering"


def _products(db, producer, *specs):
    rows = [Product(producer_id=producer.id, **spec) for spec in specs]
    db.add_all(rows)
    db.commit()
    return rows


def test_opens_many_and_lists_the_ones_without_a_price(client, db, flag_on):  # noqa: F811
    owner, producer = _owner(db)
    bread, cake, jam = _products(
        db,
        producer,
        {"name": "חלה", "price_min": 28, "is_orderable": False},
        {"name": "עוגה", "is_orderable": False},
        {"name": "ריבה", "price_min": 30, "lead_days": 2},
    )
    res = client.patch(
        URL,
        json={
            "product_ids": [str(p.id) for p in (bread, cake, jam)],
            "is_orderable": True,
        },
        headers=auth_header(owner),
    )
    assert res.status_code == 200, res.text
    assert res.json()["needs_price"] == [str(cake.id)]
    rows = {p["name"]: p for p in res.json()["products"]}
    assert (rows["חלה"]["is_orderable"], rows["ריבה"]["is_orderable"]) == (True, True)
    assert rows["עוגה"]["is_orderable"] is False
    assert rows["ריבה"]["lead_days"] == 2  # omitted = kept


def test_sold_out_and_lead_days_in_one_call(client, db, flag_on):  # noqa: F811
    owner, producer = _owner(db)
    a, b = _products(
        db, producer, {"name": "א", "price_min": 5}, {"name": "ב", "price_min": 5}
    )
    res = client.patch(
        URL,
        json={"product_ids": [str(a.id), str(b.id)], "in_stock": False, "lead_days": 3},
        headers=auth_header(owner),
    )
    assert res.status_code == 200
    db.refresh(a)
    db.refresh(b)
    assert (a.in_stock, b.in_stock, a.lead_days, b.lead_days) == (False, False, 3, 3)
    res = client.patch(
        URL,
        json={"product_ids": [str(a.id)], "lead_days": None},
        headers=auth_header(owner),
    )
    db.refresh(a)
    assert (res.status_code, a.lead_days) == (200, None)


def test_another_businesss_product_makes_it_404_and_nothing_changes(
    client, db, flag_on
):  # noqa: F811
    owner, producer = _owner(db)
    _, other = _owner(db)
    (mine,) = _products(db, producer, {"name": "שלי", "price_min": 5})
    (theirs,) = _products(db, other, {"name": "שלה", "price_min": 5})
    res = client.patch(
        URL,
        json={"product_ids": [str(mine.id), str(theirs.id)], "in_stock": False},
        headers=auth_header(owner),
    )
    assert res.status_code == 404
    db.refresh(mine)
    db.refresh(theirs)
    assert (mine.in_stock, theirs.in_stock) == (True, True)


def test_a_draft_is_not_reachable(client, db, flag_on):  # noqa: F811
    owner, producer = _owner(db)
    (draft,) = _products(
        db, producer, {"name": "טיוטה", "price_min": 5, "is_draft": True}
    )
    res = client.patch(
        URL,
        json={"product_ids": [str(draft.id)], "in_stock": False},
        headers=auth_header(owner),
    )
    assert res.status_code == 404


def test_anonymous_and_non_business_callers_are_refused(client, db, flag_on):  # noqa: F811
    _, producer = _owner(db)
    (p,) = _products(db, producer, {"name": "לחם", "price_min": 5})
    body = {"product_ids": [str(p.id)], "in_stock": False}
    anon = client.patch(URL, json=body)
    consumer = client.patch(URL, json=body, headers=auth_header(make_user(db)))
    assert (anon.status_code, consumer.status_code) == (401, 403)
    db.refresh(p)
    assert p.in_stock is True


def test_a_call_with_no_change_or_a_null_switch_is_refused(client, db, flag_on):  # noqa: F811
    owner, producer = _owner(db)
    (p,) = _products(db, producer, {"name": "לחם", "price_min": 5})
    none = client.patch(
        URL, json={"product_ids": [str(p.id)]}, headers=auth_header(owner)
    )
    null = client.patch(
        URL,
        json={"product_ids": [str(p.id)], "in_stock": None},
        headers=auth_header(owner),
    )
    empty = client.patch(
        URL, json={"product_ids": [], "in_stock": False}, headers=auth_header(owner)
    )
    assert (none.status_code, null.status_code, empty.status_code) == (422, 422, 422)


# --- review (06/12): restock emails, the cap, duplicates ----------------------


def test_back_in_stock_in_bulk_sends_the_waiting_buyers_their_email(
    client,
    db,
    flag_on,  # noqa: F811
    monkeypatch,
):
    """The same rule as the per-row PUT (MEH-4000): back on an open menu →
    one email to each buyer who asked, and the request is gone."""
    from app.models.email_outbox import EmailOutbox
    from app.models.product_restock import ProductRestockRequest

    from app.config import settings
    from tests.test_meh3263_order_route import Shop

    # The restock service reads the setting itself (product_restock.on_open_menu).
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    shop = Shop(db)  # ordering on, a pickup window: an open menu
    bread, cheese = shop.bread, shop.cheese
    bread.in_stock = cheese.in_stock = False
    buyer = make_user(db, email="bulk-restock-4344@example.com")
    db.add(ProductRestockRequest(user_id=buyer.id, product_id=bread.id))
    db.commit()
    res = client.patch(
        URL,
        json={"product_ids": [str(bread.id), str(cheese.id)], "in_stock": True},
        headers=shop.headers,
    )
    assert res.status_code == 200, res.text
    db.expire_all()
    owed = db.query(EmailOutbox).filter_by(kind="back_in_stock").all()
    assert [r.to_email for r in owed] == ["bulk-restock-4344@example.com"]
    assert db.query(ProductRestockRequest).filter_by(product_id=bread.id).count() == 0


def test_more_ids_than_the_products_cap_is_422(client, db, flag_on):  # noqa: F811
    from uuid import uuid4

    from app.limits import MAX_PRODUCTS

    owner, _ = _owner(db)
    res = client.patch(
        URL,
        json={
            "product_ids": [str(uuid4()) for _ in range(MAX_PRODUCTS + 1)],
            "in_stock": False,
        },
        headers=auth_header(owner),
    )
    assert res.status_code == 422


def test_an_id_twice_is_changed_once(client, db, flag_on):  # noqa: F811
    owner, producer = _owner(db)
    (bread,) = _products(db, producer, {"name": "חלה", "price_min": 28})
    res = client.patch(
        URL,
        json={"product_ids": [str(bread.id), str(bread.id)], "in_stock": False},
        headers=auth_header(owner),
    )
    assert res.status_code == 200, res.text
    db.refresh(bread)
    assert bread.in_stock is False
