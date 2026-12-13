"""
Module:   test_meh4623_item_interest
Purpose:  «מה מעניין אצלכם»: POST /producers/{id}/item-click counts a product
          or gallery-photo open for the business's own items only, never for
          a bot, the owner or a non-approved business; GET
          /producers/me/analytics returns `item_interest`, top 5 of each.
Related:  backend/app/services/item_interest.py.
History:  MEH-4623 (creation).
"""

from __future__ import annotations

from datetime import datetime, time, timedelta

from app.models import ProducerItemClickDaily, Product
from app.services.item_interest import item_interest, photo_key
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_producer, make_user

PHOTOS = [f"https://res.cloudinary.com/x/{i}.jpg" for i in range(7)]
BROWSER = {"user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1"}


def _url(pid):
    return f"/producers/{pid}/item-click"


def _clicks(db, producer):
    return {
        (r.kind, r.item): r.clicks
        for r in db.query(ProducerItemClickDaily).filter_by(producer_id=producer.id).all()
    }


def test_product_and_photo_opens_are_counted(client, db):
    producer = make_producer(db, name="מאפייה", images=PHOTOS[:3])
    bread = Product(producer_id=producer.id, name="לחם")
    db.add(bread)
    db.commit()
    for _ in range(2):
        assert client.post(_url(producer.id), json={"kind": "product", "item": str(bread.id)}, headers=BROWSER).status_code == 204
    client.post(_url(producer.id), json={"kind": "photo", "item": PHOTOS[1]}, headers=BROWSER)
    db.expire_all()
    got = _clicks(db, producer)
    assert got[("product", str(bread.id))] == 2
    assert got[("photo", photo_key(PHOTOS[1]))] == 1
    # The lifecycle columns must not reveal a time of visit.
    rows = db.query(ProducerItemClickDaily).filter_by(producer_id=producer.id).all()
    for row in rows:
        assert row.created_at == row.updated_at == datetime.combine(row.day, time.min)
    # The photo URL itself is never stored.
    assert all(PHOTOS[1] not in item for _, item in got)


def test_items_that_are_not_the_business_own_count_nothing(client, db):
    producer = make_producer(db, name="שלי", images=PHOTOS[:1])
    other = make_producer(db, name="אחר")
    foreign = Product(producer_id=other.id, name="של אחר")
    draft = Product(producer_id=producer.id, name="טיוטה", is_draft=True)
    db.add_all([foreign, draft])
    db.commit()
    for body in (
        {"kind": "product", "item": str(foreign.id)},
        {"kind": "product", "item": str(draft.id)},
        {"kind": "product", "item": "not-a-uuid"},
        {"kind": "photo", "item": "https://evil.example/x.jpg"},
    ):
        assert client.post(_url(producer.id), json=body, headers=BROWSER).status_code == 204
    assert _clicks(db, producer) == {}
    assert client.post(_url(producer.id), json={"kind": "video", "item": "x"}, headers=BROWSER).status_code == 422


def test_bot_owner_and_unapproved_count_nothing(client, db):
    producer = make_producer(db, name="מחלבה", images=PHOTOS[:1])
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    pending = make_producer(db, name="ממתין", status="pending", images=PHOTOS[:1])
    db.commit()
    body = {"kind": "photo", "item": PHOTOS[0]}
    client.post(_url(producer.id), json=body, headers={"user-agent": "Googlebot/2.1"})
    client.post(_url(producer.id), json=body, headers={**BROWSER, **auth_header(owner)})
    client.post(_url(pending.id), json=body, headers=BROWSER)
    assert _clicks(db, producer) == {}
    assert _clicks(db, pending) == {}


def test_analytics_returns_top_five_still_on_the_page(client, db):
    producer = make_producer(db, name="חווה", images=PHOTOS)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    products = [Product(producer_id=producer.id, name=f"מוצר {i}") for i in range(7)]
    db.add_all(products)
    db.commit()
    today = israel_today()
    for i, p in enumerate(products):
        db.add(ProducerItemClickDaily(producer_id=producer.id, day=today, kind="product", item=str(p.id), clicks=i + 1))
    for i, url in enumerate(PHOTOS):
        db.add(ProducerItemClickDaily(producer_id=producer.id, day=today, kind="photo", item=photo_key(url), clicks=10 - i))
    # Older than 30 days: left out.
    db.add(ProducerItemClickDaily(producer_id=producer.id, day=today - timedelta(days=40), kind="product", item=str(products[0].id), clicks=99))
    # A photo no longer on the page: left out.
    db.add(ProducerItemClickDaily(producer_id=producer.id, day=today, kind="photo", item=photo_key("https://gone/x.jpg"), clicks=50))
    db.commit()

    out = client.get("/producers/me/analytics", headers=auth_header(owner)).json()["item_interest"]
    assert [p["name"] for p in out["products"]] == ["מוצר 6", "מוצר 5", "מוצר 4", "מוצר 3", "מוצר 2"]
    assert out["products"][0]["clicks"] == 7
    assert [p["url"] for p in out["photos"]] == PHOTOS[:5]


def test_nothing_opened_yet_is_two_empty_lists(db):
    producer = make_producer(db, name="שקט")
    db.commit()
    assert item_interest(db, producer.id, []) == {"products": [], "photos": []}
