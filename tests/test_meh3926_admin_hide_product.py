"""MEH-3926 — the admin hides a product from a live page, a page with an
owner included, and shows it again (Fischgrund 27/11: «תוספת ללחם» on a live
page answered 409 to every admin tool).

A hidden product is out of every public read like a draft: the business page,
search, the order menu, an order. The owner still sees it in her dashboard,
marked, and her own save does not bring it back. Guard tests send a
schema-valid body (Regression rule 6), so a 4xx is the guard, not pydantic.
"""

from __future__ import annotations

import uuid

from app.models import Product
from tests.conftest import auth_header, make_producer, make_user
from tests.test_meh3263_order_route import (  # noqa: F401  (fixtures)
    Shop,
    flag_on,
    send,
    sent,
)

HIDE = {"hidden": True}
SHOW = {"hidden": False}


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def _owned_page(db):
    producer = make_producer(db, status="approved")
    owner = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    owner.producer_id = producer.id
    owner.is_producer = True
    db.commit()
    return producer, owner


def _product(db, producer, name="תוספת ללחם"):
    row = Product(producer_id=producer.id, name=name, price_min=12, price_max=12)
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _url(producer_id, product_id):
    return f"/admin/producers/{producer_id}/products/{product_id}/hidden"


def _public_ids(client, producer):
    r = client.get(f"/producers/{producer.id}")
    assert r.status_code == 200, r.text
    return {p["id"] for p in r.json()["products"]}


def test_admin_hides_a_product_on_an_owned_live_page(client, db):
    producer, owner = _owned_page(db)
    keep = _product(db, producer, name="לחם שאור")
    gone = _product(db, producer)
    assert str(gone.id) in _public_ids(client, producer)

    r = client.put(_url(producer.id, gone.id), json=HIDE, headers=auth_header(_admin(db)))
    assert r.status_code == 200, r.text
    assert r.json()["hidden_by_admin_at"] is not None

    # The public page loses it and keeps the other product.
    ids = _public_ids(client, producer)
    assert str(gone.id) not in ids and str(keep.id) in ids

    # The owner still sees it, marked.
    mine = client.get("/producers/me/products", headers=auth_header(owner)).json()
    marked = {p["id"]: p["hidden_by_admin_at"] for p in mine}
    assert marked[str(gone.id)] is not None and marked[str(keep.id)] is None

    # The admin edit page lists it apart, to show it again.
    admin = client.get(f"/admin/producers/{producer.id}", headers=auth_header(_admin(db)))
    body = admin.json()
    assert str(gone.id) not in {p["id"] for p in body["products"]}
    assert [p["id"] for p in body["hidden_products"]] == [str(gone.id)]


def test_show_again_puts_it_back(client, db):
    producer, _ = _owned_page(db)
    product = _product(db, producer)
    admin = auth_header(_admin(db))
    assert client.put(_url(producer.id, product.id), json=HIDE, headers=admin).status_code == 200
    r = client.put(_url(producer.id, product.id), json=SHOW, headers=admin)
    assert r.status_code == 200, r.text
    assert r.json()["hidden_by_admin_at"] is None
    assert str(product.id) in _public_ids(client, producer)


def test_hiding_twice_keeps_the_first_time(client, db):
    producer, _ = _owned_page(db)
    product = _product(db, producer)
    admin = auth_header(_admin(db))
    first = client.put(_url(producer.id, product.id), json=HIDE, headers=admin).json()
    second = client.put(_url(producer.id, product.id), json=HIDE, headers=admin).json()
    assert first["hidden_by_admin_at"] == second["hidden_by_admin_at"]


def test_the_owner_save_does_not_unhide(client, db):
    producer, owner = _owned_page(db)
    product = _product(db, producer)
    client.put(_url(producer.id, product.id), json=HIDE, headers=auth_header(_admin(db)))
    r = client.put(
        f"/producers/me/products/{product.id}",
        json={"name": "תוספת ללחם", "hidden_by_admin_at": None},
        headers=auth_header(owner),
    )
    assert r.status_code in (200, 422), r.text
    db.refresh(product)
    assert product.hidden_by_admin_at is not None
    assert str(product.id) not in _public_ids(client, producer)


def test_hidden_product_is_not_in_search(client, db):
    producer, _ = _owned_page(db)
    product = _product(db, producer, name="קרקרזיתים")
    before = client.get("/search", params={"q": "קרקרזיתים"}).json()
    assert str(product.id) in {p["id"] for p in before.get("products", [])}
    client.put(_url(producer.id, product.id), json=HIDE, headers=auth_header(_admin(db)))
    after = client.get("/search", params={"q": "קרקרזיתים"}).json()
    assert str(product.id) not in {p["id"] for p in after.get("products", [])}


def test_hidden_product_is_off_the_order_menu_and_cannot_be_ordered(
    client, db, flag_on, sent
):
    shop = Shop(db)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    assert str(shop.bread.id) in {p["id"] for p in menu["products"]}
    r = client.put(
        _url(shop.id, shop.bread.id), json=HIDE, headers=auth_header(_admin(db))
    )
    assert r.status_code == 200, r.text
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    assert str(shop.bread.id) not in {p["id"] for p in menu.get("products", [])}
    res = send(client, shop, sent, items=[{"product_id": str(shop.bread.id), "qty": 1}])
    assert res.status_code == 409, res.text


def test_refuses_anonymous_consumer_and_owner(client, db):
    producer, owner = _owned_page(db)
    product = _product(db, producer)
    consumer = make_user(db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com")
    url = _url(producer.id, product.id)
    assert client.put(url, json=HIDE).status_code == 401
    for who in (consumer, owner):
        assert client.put(url, json=HIDE, headers=auth_header(who)).status_code == 403
    db.refresh(product)
    assert product.hidden_by_admin_at is None


def test_product_of_another_business_is_404(client, db):
    mine, _ = _owned_page(db)
    other = make_producer(db, name="עסק אחר", status="approved")
    product = _product(db, other)
    r = client.put(_url(mine.id, product.id), json=HIDE, headers=auth_header(_admin(db)))
    assert r.status_code == 404
    db.refresh(product)
    assert product.hidden_by_admin_at is None


def test_a_draft_product_is_404(client, db):
    producer, _ = _owned_page(db)
    draft = Product(producer_id=producer.id, name="טיוטה", is_draft=True)
    db.add(draft)
    db.commit()
    r = client.put(_url(producer.id, draft.id), json=HIDE, headers=auth_header(_admin(db)))
    assert r.status_code == 404
    db.refresh(draft)
    assert draft.hidden_by_admin_at is None


def test_admin_sets_price_on_an_owned_page(client, db):
    # MEH-3943's route (MEH-3942) already took any business; this pins the
    # owned case the new edit-page control relies on.
    producer, _ = _owned_page(db)
    product = _product(db, producer)
    r = client.put(
        f"/admin/producers/{producer.id}/products/{product.id}/price",
        json={"price_min": None, "price_max": None},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    db.refresh(product)
    assert product.price_min is None


def test_hiding_the_featured_product_clears_the_vote(client, db):
    producer, _ = _owned_page(db)
    product = _product(db, producer)
    producer.top_product_id = product.id
    producer.top_product_name = product.name
    db.commit()
    client.put(_url(producer.id, product.id), json=HIDE, headers=auth_header(_admin(db)))
    db.refresh(producer)
    assert producer.top_product_id is None and producer.top_product_name is None


def test_a_bag_item_no_longer_shows_a_product_hidden_after_it_was_linked():
    from types import SimpleNamespace

    from app.services.rescue_reads import _item_product

    shown = SimpleNamespace(hidden_by_admin_at=None)
    hidden = SimpleNamespace(hidden_by_admin_at="2026-12-09T21:00:00Z")
    assert _item_product(SimpleNamespace(product_id=1, product=shown)) is shown
    assert _item_product(SimpleNamespace(product_id=1, product=hidden)) is None
