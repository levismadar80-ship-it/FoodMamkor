"""Sale price «במקום X ₪» on a product (Sapir 26/12/2026, Shopify item 3).

The prior price is always the product's own regular price, so the rules are
held here one test each: 30 days at the regular price before a sale, at most
30 days of sale, lower than the regular price, only a one-price product, a
change of the regular price ends the sale, the next sale waits 30 days after
the last one ended, and the order and the menu charge the sale price while it
runs. Plus: only the owner writes it (IDOR), and no request carries a prior
price.
"""

from datetime import timedelta

from app.models.catalog import ProductVariant
from app.services import product_sale as ps
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    slot_of,
    valid_order_payload,
)
from tests.conftest import auth_header, make_producer, make_user

DAY = timedelta(days=1)


def _age(db, product, days=40):
    """The regular price has stood `days` days (the row is new in a test)."""
    product.price_changed_at = utc_now() - days * DAY
    db.commit()


def _put(client, shop, product, price, days=7, user=None):
    ends = (utc_now() + days * DAY).isoformat()
    return client.put(
        f"/producers/me/products/{product.id}/sale",
        json={"price_agorot": price, "ends_at": ends},
        headers=auth_header(user or shop.owner),
    )


def _menu_bread(client, shop):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    return next(p for p in menu["products"] if p["id"] == str(shop.bread.id))


def test_a_sale_opens_after_30_days_and_shows_the_regular_price(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    res = _put(client, shop, shop.bread, 2200)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["sale"]["price_agorot"] == 2200
    assert body["sale"]["regular_agorot"] == 2800  # the product's own price
    assert body["sale_price_agorot"] == 2200


def test_a_request_cannot_carry_a_prior_price(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    res = client.put(
        f"/producers/me/products/{shop.bread.id}/sale",
        json={
            "price_agorot": 2200,
            "ends_at": (utc_now() + DAY).isoformat(),
            "regular_agorot": 9900,
        },
        headers=auth_header(shop.owner),
    )
    assert res.status_code == 422, res.text
    db.refresh(shop.bread)
    assert shop.bread.sale_price_agorot is None


def test_a_new_price_waits_30_days(client, db):
    shop = Shop(db)
    _age(db, shop.bread, days=10)
    res = _put(client, shop, shop.bread, 2200)
    assert res.status_code == 409
    assert res.json()["detail"] == ps.TOO_SOON_DETAIL


def test_unknown_change_date_reads_as_the_last_edit(client, db):
    shop = Shop(db)
    shop.bread.price_changed_at = None
    db.commit()  # updated_at = now: the price may have changed today
    res = _put(client, shop, shop.bread, 2200)
    assert res.status_code == 409
    assert res.json()["detail"] == ps.TOO_SOON_DETAIL


def test_the_sale_must_be_lower(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    for price in (2800, 3000):
        res = _put(client, shop, shop.bread, price)
        assert res.status_code == 409
        assert res.json()["detail"] == ps.NOT_LOWER_DETAIL


def test_the_sale_runs_at_most_30_days(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    res = _put(client, shop, shop.bread, 2200, days=31)
    assert res.status_code == 409
    assert res.json()["detail"] == ps.ENDS_DETAIL
    assert _put(client, shop, shop.bread, 2200, days=30).status_code == 200
    # Changing the running sale cannot stretch it past 30 days from its start.
    db.refresh(shop.bread)
    shop.bread.sale_started_at = utc_now() - 20 * DAY
    db.commit()
    assert _put(client, shop, shop.bread, 2100, days=15).status_code == 409
    assert _put(client, shop, shop.bread, 2100, days=5).status_code == 200


def test_a_range_or_a_size_with_its_own_price_has_no_sale(client, db):
    shop = Shop(db)
    _age(db, shop.cheese)  # 110–130 a kilo
    res = _put(client, shop, shop.cheese, 9000)
    assert res.status_code == 409
    assert res.json()["detail"] == ps.NOT_ELIGIBLE_DETAIL
    db.add(
        ProductVariant(
            product_id=shop.bread.id, name="גדולה", price_agorot=3500, position=0
        )
    )
    db.commit()
    _age(db, shop.bread)
    assert (
        _put(client, shop, shop.bread, 2200).json()["detail"] == ps.NOT_ELIGIBLE_DETAIL
    )


def test_changing_the_regular_price_ends_the_sale(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    assert _put(client, shop, shop.bread, 2200).status_code == 200
    db.refresh(shop.bread)
    shop.bread.price_min = 26  # any writer: owner form, admin, import
    shop.bread.price_max = 26
    db.commit()
    db.refresh(shop.bread)
    assert ps.sale_running(shop.bread) is False
    assert shop.bread.public_sale is None
    assert shop.bread.price_changed_at > utc_now() - DAY


def test_the_next_sale_waits_30_days_after_the_last(client, db):
    shop = Shop(db)
    _age(db, shop.bread, days=90)
    assert _put(client, shop, shop.bread, 2200).status_code == 200
    res = client.delete(
        f"/producers/me/products/{shop.bread.id}/sale", headers=auth_header(shop.owner)
    )
    assert res.status_code == 200
    assert res.json()["sale"] is None
    again = _put(client, shop, shop.bread, 2000)
    assert again.status_code == 409
    assert again.json()["detail"] == ps.TOO_SOON_DETAIL
    assert again.json()["detail"]
    owner_view = client.get("/producers/me/products", headers=auth_header(shop.owner))
    row = next(p for p in owner_view.json() if p["id"] == str(shop.bread.id))
    assert row["sale_opens_at"] is not None


def test_an_ended_sale_charges_the_regular_price(db):
    shop = Shop(db)
    shop.bread.sale_price_agorot = 2200
    shop.bread.sale_started_at = utc_now() - 10 * DAY
    shop.bread.sale_ends_at = utc_now() - DAY
    db.commit()
    assert ps.price_agorot_now(shop.bread) == (2800, 2800)


def test_the_menu_and_the_order_charge_the_sale_price(client, db, flag_on, sent):
    shop = Shop(db)
    _age(db, shop.bread)
    assert _put(client, shop, shop.bread, 2200).status_code == 200
    item = _menu_bread(client, shop)
    assert item["price_min_agorot"] == 2200
    assert item["sale"]["regular_agorot"] == 2800
    slot = slot_of(client, shop)
    body = valid_order_payload(
        shop,
        slot,
        code_for(client, shop, sent),
        items=[{"product_id": str(shop.bread.id), "qty": 2}],
    )
    res = client.post("/product-orders", json=body)
    assert res.status_code == 201, res.text
    assert res.json()["items"][0]["unit_price_agorot"] == 2200
    assert res.json()["estimated_total_agorot"] == 4400


def test_only_the_owner_writes_the_sale(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    other = make_producer(db, name="אחר")
    stranger = make_user(db, role="producer", email="stranger-sale@example.com")
    stranger.producer_id = other.id
    stranger.is_producer = True
    db.commit()
    assert _put(client, shop, shop.bread, 2200, user=stranger).status_code == 404
    res = client.delete(
        f"/producers/me/products/{shop.bread.id}/sale", headers=auth_header(stranger)
    )
    assert res.status_code == 404
    db.refresh(shop.bread)
    assert shop.bread.sale_price_agorot is None


def test_a_size_price_counts_as_a_price_change(client, db):
    """Review 27/12: «200» product whose only size sold at 100; dropping the
    size must not let a sale open at once «במקום 200»."""
    shop = Shop(db)
    size = ProductVariant(
        product_id=shop.bread.id, name="גדולה", price_agorot=1500, position=0
    )
    db.add(size)
    db.commit()
    _age(db, shop.bread)
    db.delete(size)
    db.commit()
    db.refresh(shop.bread)
    assert shop.bread.price_changed_at > utc_now() - DAY
    assert _put(client, shop, shop.bread, 2200).json()["detail"] == ps.TOO_SOON_DETAIL


def test_a_size_price_added_mid_sale_ends_it_for_good(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    assert _put(client, shop, shop.bread, 2200).status_code == 200
    size = ProductVariant(
        product_id=shop.bread.id, name="גדולה", price_agorot=3500, position=0
    )
    db.add(size)
    db.commit()
    db.delete(size)  # the size goes: the old sale must not come back
    db.commit()
    db.refresh(shop.bread)
    assert ps.sale_running(shop.bread) is False


def test_a_size_without_its_own_price_changes_nothing(client, db):
    shop = Shop(db)
    _age(db, shop.bread)
    db.add(ProductVariant(product_id=shop.bread.id, name="רגילה", position=0))
    db.commit()
    db.refresh(shop.bread)
    assert shop.bread.price_changed_at < utc_now() - 30 * DAY


def test_a_rescue_item_strikes_the_sale_price_not_the_old_one(client, db):
    from app.services.rescue_items import regular_price_agorot

    shop = Shop(db)
    _age(db, shop.bread)
    assert regular_price_agorot(shop.bread) == 2800
    assert _put(client, shop, shop.bread, 2200).status_code == 200
    db.refresh(shop.bread)
    assert regular_price_agorot(shop.bread) == 2200


def test_the_chat_and_the_agents_summary_quote_the_sale_price(monkeypatch):
    from types import SimpleNamespace

    from app.services.chat_business_context import _price
    from app.services import mcp_directory

    monkeypatch.setattr(mcp_directory, "product_extra", lambda _p: {})

    sale = SimpleNamespace(price_agorot=2200, regular_agorot=2800, ends_at=utc_now())
    p = SimpleNamespace(
        name="לחם", description=None, price_min=28, price_max=None,
        price_unit="unit", variants=[], sale=sale,
    )
    assert _price(p) == "22 ₪ במבצע, במקום 28 ₪"
    assert mcp_directory._product_summary(p)["price"]["min"] == 22
