"""MEH-3977 — «מתוצרת»: a shop's product names the business on the site that
makes it, and the business page links there (Sapir 03/12/2026: Pri Teva's
eggs come from Ilan Halulan).

Every guard test sends a schema-valid body (Regression rule 6), so a 4xx here
is the guard, not pydantic.
"""

import uuid

from app.models import Product
from tests.conftest import auth_header, make_producer, make_user


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def _shop_and_source(db, source_status="approved"):
    shop = make_producer(db, name="פרי טבע", status="approved")
    shop.slug = f"shop-{uuid.uuid4().hex[:6]}"
    source = make_producer(db, name="משק בורוכוב", status=source_status)
    source.slug = f"src-{uuid.uuid4().hex[:6]}"
    product = Product(producer_id=shop.id, name="ביצי חופש, תבנית 12")
    db.add(product)
    db.commit()
    return shop, source, product


def _url(shop_id, product_id):
    return f"/admin/producers/{shop_id}/products/{product_id}/source"


def _page_product(client, shop):
    r = client.get(f"/producers/by-slug/{shop.slug}")
    assert r.status_code == 200, r.text
    (row,) = r.json()["products"]
    return row


def test_admin_links_a_product_and_the_page_shows_the_source(client, db):
    shop, source, product = _shop_and_source(db)
    r = client.put(
        _url(shop.id, product.id),
        json={"source_producer_id": str(source.id)},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    assert r.json()["source_producer"] == {"name": "משק בורוכוב", "slug": source.slug}
    assert _page_product(client, shop)["source_producer"] == {
        "name": "משק בורוכוב",
        "slug": source.slug,
    }


def test_no_source_reads_null(client, db):
    shop, _source, _product = _shop_and_source(db)
    assert _page_product(client, shop)["source_producer"] is None


def test_a_source_that_leaves_the_site_shows_no_dead_link(client, db):
    shop, source, product = _shop_and_source(db)
    product.source_producer_id = source.id
    source.status = "hidden"
    db.commit()
    assert _page_product(client, shop)["source_producer"] is None
    # The stored link stays, so it comes back when the source is live again.
    db.refresh(product)
    assert product.source_producer_id == source.id


def test_null_clears(client, db):
    shop, source, product = _shop_and_source(db)
    product.source_producer_id = source.id
    db.commit()
    r = client.put(
        _url(shop.id, product.id),
        json={"source_producer_id": None},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 200, r.text
    db.refresh(product)
    assert product.source_producer_id is None


def test_refuses_a_source_that_is_not_live_or_is_the_shop_itself(client, db):
    shop, pending, product = _shop_and_source(db, source_status="pending")
    admin = _admin(db)
    for source_id in (pending.id, shop.id, uuid.uuid4()):
        r = client.put(
            _url(shop.id, product.id),
            json={"source_producer_id": str(source_id)},
            headers=auth_header(admin),
        )
        assert r.status_code == 422, (source_id, r.text)
    db.refresh(product)
    assert product.source_producer_id is None


def test_refuses_anonymous_consumer_and_owner(client, db):
    shop, source, product = _shop_and_source(db)
    owner = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    owner.producer_id = shop.id
    owner.is_producer = True
    consumer = make_user(
        db, role="consumer", email=f"c{uuid.uuid4().hex[:8]}@example.com"
    )
    db.commit()
    url = _url(shop.id, product.id)
    body = {"source_producer_id": str(source.id)}
    assert client.put(url, json=body).status_code == 401
    for who in (consumer, owner):
        assert client.put(url, json=body, headers=auth_header(who)).status_code == 403
    db.refresh(product)
    assert product.source_producer_id is None


def test_another_business_product_is_a_404(client, db):
    shop, source, _product = _shop_and_source(db)
    other = Product(producer_id=source.id, name="ביצים")
    db.add(other)
    db.commit()
    r = client.put(
        _url(shop.id, other.id),
        json={"source_producer_id": None},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 404


def test_deleting_the_source_keeps_the_shop_product(client, db):
    shop, source, product = _shop_and_source(db)
    product.source_producer_id = source.id
    db.commit()
    product_id = product.id
    db.delete(source)
    db.commit()
    db.expire_all()
    row = db.get(Product, product_id)
    assert row is not None and row.source_producer_id is None


def test_refuses_an_organizer_and_a_test_row_and_hides_them_on_the_page(client, db):
    shop, source, product = _shop_and_source(db)
    admin = _admin(db)
    for flip in ("kind", "is_test"):
        source.kind, source.is_test = (
            ("organizer", False) if flip == "kind" else ("producer", True)
        )
        db.commit()
        r = client.put(
            _url(shop.id, product.id),
            json={"source_producer_id": str(source.id)},
            headers=auth_header(admin),
        )
        assert r.status_code == 422, (flip, r.text)
        product.source_producer_id = source.id
        db.commit()
        assert _page_product(client, shop)["source_producer"] is None, flip
        product.source_producer_id = None
        db.commit()


def test_refuses_a_source_with_no_page(client, db):
    shop, source, product = _shop_and_source(db)
    source.slug = None
    db.commit()
    r = client.put(
        _url(shop.id, product.id),
        json={"source_producer_id": str(source.id)},
        headers=auth_header(_admin(db)),
    )
    assert r.status_code == 422, r.text
