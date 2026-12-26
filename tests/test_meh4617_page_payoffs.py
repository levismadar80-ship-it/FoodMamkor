"""
Module:   test_meh4617_page_payoffs
Purpose:  «מה עוד אפשר להוסיף לחנות שלכם»: GET /producers/me/analytics returns
          `page_payoffs`, what the page is missing (gallery of 3+, a photo on
          every product, an owner photo), with site-wide WhatsApp taps per 100
          views only when each side has 20+ businesses with 30+ views and the
          difference is clear.
Related:  backend/app/services/page_payoffs.py.
History:  MEH-4617 (creation).
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.models import ProducerAnalyticsDaily, Product
from app.services import page_payoffs as pp
from app.utils.clock import israel_today
from tests.conftest import auth_header, make_producer, make_user

URL = "/producers/me/analytics"
PHOTOS = ["https://res.cloudinary.com/x/a.jpg", "https://res.cloudinary.com/x/b.jpg", "https://res.cloudinary.com/x/c.jpg"]


@pytest.fixture(autouse=True)
def _fresh_cache():
    pp._reset_cache()
    yield
    pp._reset_cache()


def _owner(client, db, **kw):
    producer = make_producer(db, **kw)
    owner = make_user(db, role="producer")
    owner.producer_id = producer.id
    db.commit()
    return producer, owner


def _stats(db, producer, views: int, clicks: int) -> None:
    db.add(
        ProducerAnalyticsDaily(
            producer_id=producer.id,
            day=israel_today() - timedelta(days=2),
            views_unique=views,
            whatsapp_clicks=clicks,
        )
    )


def test_features_rules():
    f = pp._features(PHOTOS[:2], "", 0, 0)
    assert f == {"gallery": False, "product_photos": None, "owner_photo": False}
    f = pp._features(PHOTOS, " https://x/o.jpg ", 3, 3)
    assert f == {"gallery": True, "product_photos": True, "owner_photo": True}
    assert pp._features([], None, 3, 2)["product_photos"] is False


def test_nothing_missing_hides_the_card(client, db):
    producer, owner = _owner(client, db, name="מאפיית הכפר", images=PHOTOS)
    producer.owner_photo_url = "https://res.cloudinary.com/x/owner.jpg"
    db.add(Product(producer_id=producer.id, name="לחם", image_url="https://res.cloudinary.com/x/p.jpg"))
    db.commit()
    res = client.get(URL, headers=auth_header(owner))
    assert res.status_code == 200
    assert res.json()["page_payoffs"] == []


def test_admin_hidden_product_without_photo_is_not_counted(client, db):
    # Reviewer 20/12: a product the admin hid is not on the page, so its
    # missing photo must not ask the owner to add one.
    from app.utils.clock import utc_now

    producer, owner = _owner(client, db, name="מאפיית הכפר", images=PHOTOS)
    producer.owner_photo_url = "https://res.cloudinary.com/x/owner.jpg"
    db.add(Product(producer_id=producer.id, name="לחם", image_url="https://res.cloudinary.com/x/p.jpg"))
    db.add(Product(producer_id=producer.id, name="עוגה", hidden_by_admin_at=utc_now()))
    db.commit()
    res = client.get(URL, headers=auth_header(owner))
    assert res.json()["page_payoffs"] == []


def test_small_sample_lists_what_is_missing_without_numbers(client, db):
    producer, owner = _owner(client, db, name="מחלבת הגבעה", images=[])
    db.add(Product(producer_id=producer.id, name="גבינה"))
    db.commit()
    res = client.get(URL, headers=auth_header(owner))
    items = res.json()["page_payoffs"]
    assert [i["key"] for i in items] == ["gallery", "product_photos", "owner_photo"]
    assert all(i["with_per_100"] is None and i["without_per_100"] is None for i in items)


def test_product_photos_item_counts_missing_out_of_total(client, db):
    # Products-without-photo reminder (25/12/2026): the card says how many,
    # not «some». Whitespace counts as no photo, as in the site-wide split.
    producer, owner = _owner(client, db, name="מחלבת הגבעה", images=PHOTOS)
    producer.owner_photo_url = "https://res.cloudinary.com/x/owner.jpg"
    db.add(Product(producer_id=producer.id, name="גבינה", image_url="https://res.cloudinary.com/x/p.jpg"))
    db.add(Product(producer_id=producer.id, name="יוגורט", image_url="  "))
    db.add(Product(producer_id=producer.id, name="לבנה"))
    db.commit()
    items = client.get(URL, headers=auth_header(owner)).json()["page_payoffs"]
    assert [(i["key"], i["missing_count"], i["total"]) for i in items] == [
        ("product_photos", 2, 3)
    ]
    assert pp.product_photo_counts(db, producer.id) == (3, 1)


def test_no_products_means_no_product_photo_item(client, db):
    producer, owner = _owner(client, db, name="חוות הזיתים", images=PHOTOS)
    db.commit()
    keys = [i["key"] for i in client.get(URL, headers=auth_header(owner)).json()["page_payoffs"]]
    assert keys == ["owner_photo"]


def test_numbers_shown_when_both_sides_are_large_and_the_gap_is_clear(client, db):
    # 20 owner-photo pages at 6 taps / 100 views, 20 without at 2 / 100.
    for i in range(20):
        p = make_producer(db, name=f"עם תמונה {i}")
        p.owner_photo_url = "https://res.cloudinary.com/x/o.jpg"
        _stats(db, p, 50, 3)
        q = make_producer(db, name=f"בלי תמונה {i}")
        _stats(db, q, 50, 1)
    # Below 30 views: not counted at all.
    low = make_producer(db, name="מעט צפיות")
    _stats(db, low, 10, 9)
    producer, owner = _owner(client, db, name="העסק שלי", images=PHOTOS)
    db.commit()
    items = client.get(URL, headers=auth_header(owner)).json()["page_payoffs"]
    assert items == [
        {
            "key": "owner_photo",
            "with_per_100": 6.0,
            "without_per_100": 2.0,
            "missing_count": None,
            "total": None,
        }
    ]


def test_unclear_gap_shows_no_numbers(db):
    for i in range(20):
        p = make_producer(db, name=f"עם {i}")
        p.owner_photo_url = "https://res.cloudinary.com/x/o.jpg"
        _stats(db, p, 100, 3)
        q = make_producer(db, name=f"בלי {i}")
        _stats(db, q, 100, 3)
    db.commit()
    assert pp.site_rates(db)["owner_photo"] is None


def test_unapproved_businesses_are_left_out(db):
    for i in range(20):
        p = make_producer(db, name=f"טיוטה {i}", status="pending")
        p.owner_photo_url = "https://res.cloudinary.com/x/o.jpg"
        _stats(db, p, 50, 3)
        q = make_producer(db, name=f"מאושר {i}")
        _stats(db, q, 50, 1)
    db.commit()
    assert pp.site_rates(db)["owner_photo"] is None
