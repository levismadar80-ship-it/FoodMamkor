"""MEH-4421 — «התפנה היום»: a single named item beside the surprise bag.

Behaviour, through the real routes: who may name which product, where the
struck regular price comes from (the product, never the client), how many
offers one pickup point carries on one day, and what the public list shows.
The six business shapes of the plan (project files
ready-today/single-item-plan.md) are the cases below.
"""

from decimal import Decimal

from conftest import auth_header, make_producer
from test_rescue import _offer_payload, rescue_on, shop  # noqa: F401 (fixtures)

from app.models.models import RESCUE_MAX_ITEMS_PER_POINT_DAY, Product


def _product(db, producer, **over):
    fields = {
        "producer_id": producer.id,
        "name": "כיכר מחמצת",
        "price_min": Decimal("32.00"),
        "price_max": Decimal("32.00"),
        "price_unit": "unit",
    }
    fields.update(over)
    product = Product(**fields)
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


def _post(client, shop, **over):
    return client.post(
        "/rescue/offers",
        json=_offer_payload(shop["location"], **over),
        headers=auth_header(shop["owner"]),
    )


def _public(client):
    r = client.get("/rescue/offers")
    assert r.status_code == 200, r.text
    return r.json()


class TestItemFromTheProductList:
    def test_bakery_loaves_take_the_struck_price_from_the_product(
        self, client, db, shop, rescue_on
    ):
        """Bakery: 6 loaves listed at 32 ₪, now 20 ₪. The client's own worth
        (99 ₪) is ignored: the struck price is the product's regular price."""
        loaf = _product(db, shop["producer"])
        r = _post(
            client, shop, product_id=str(loaf.id), qty_total=6, price_agorot=2000,
            value_min_agorot=9900, reason="leftover",
        )
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["item_name"] == "כיכר מחמצת"
        assert body["value_min_agorot"] == body["value_max_agorot"] == 3200
        assert body["reason"] == "leftover"
        row = _public(client)[0]
        assert row["item_name"] == "כיכר מחמצת"
        assert row["value_min_agorot"] == 3200
        assert row["typical_items"] == []

    def test_a_non_whole_shekel_price_is_kept_to_the_agora(
        self, client, db, shop, rescue_on
    ):
        eggs = _product(db, shop["producer"], name="תבנית ביצים", price_min=Decimal("12.50"), price_max=None)
        r = _post(client, shop, product_id=str(eggs.id), price_agorot=800)
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] == 1250

    def test_a_per_kg_price_gives_no_struck_price(self, client, db, shop, rescue_on):
        """Vegetable farm: 2 kg tomatoes priced per kg — not the item's price."""
        tomatoes = _product(db, shop["producer"], name="עגבניות", price_unit="kg", price_min=Decimal("9"), price_max=Decimal("9"))
        r = _post(client, shop, product_id=str(tomatoes.id), item_name="2 ק״ג עגבניות", price_agorot=1000)
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] is None
        assert r.json()["item_name"] == "2 ק״ג עגבניות"

    def test_a_price_range_or_no_price_gives_no_struck_price(
        self, client, db, shop, rescue_on
    ):
        """Cook-to-order kitchen: «מחיר בפנייה» (no price) and a range."""
        tray = _product(db, shop["producer"], name="מגש אירוח", price_min=None, price_max=None)
        r = _post(client, shop, product_id=str(tray.id), price_agorot=15000, reason="cancelled_order")
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] is None
        ranged = _product(db, shop["producer"], name="עוגה בהזמנה", price_min=Decimal("100"), price_max=Decimal("180"))
        r = _post(client, shop, product_id=str(ranged.id), price_agorot=8000)
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] is None

    def test_another_business_product_is_404(self, client, db, shop, rescue_on):
        other = make_producer(db, name="עסק אחר")
        foreign = _product(db, other)
        r = _post(client, shop, product_id=str(foreign.id))
        assert r.status_code == 404
        assert r.json()["detail"] == "המוצר לא נמצא"

    def test_the_product_photo_and_allergens_stand_in(self, client, db, shop, rescue_on):
        loaf = _product(
            db, shop["producer"], image_url="https://res.cloudinary.com/x/loaf.jpg",
            description="מחמצת שיפון", allergens=["gluten"],
        )
        assert _post(client, shop, product_id=str(loaf.id), price_agorot=2000).status_code == 201
        row = _public(client)[0]
        assert row["item_image_url"] == "https://res.cloudinary.com/x/loaf.jpg"
        assert row["item_description"] == "מחמצת שיפון"
        assert row["allergens"] == ["gluten"]


class TestFreeTypedItem:
    def test_cancelled_cake_has_no_struck_price_whatever_the_client_sends(
        self, client, db, shop, rescue_on
    ):
        """Konditoria: a cancelled birthday cake, not on the list (Sapir 08/12)."""
        r = _post(
            client, shop, item_name="עוגת יום הולדת", item_description="שוקולד, קוטר 22, כיתוב מזל טוב",
            item_image_url="https://res.cloudinary.com/x/cake.jpg", reason="cancelled_order",
            qty_total=1, price_agorot=6000, value_min_agorot=12000,
        )
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["value_min_agorot"] is None and body["value_max_agorot"] is None
        assert body["product_id"] is None
        row = _public(client)[0]
        assert row["item_description"] == "שוקולד, קוטר 22, כיתוב מזל טוב"
        # Not declared, never "declared none".
        assert row["allergens"] is None

    def test_a_reason_outside_the_list_is_422(self, client, db, shop, rescue_on):
        assert _post(client, shop, item_name="עוגה", reason="free text").status_code == 422

    def test_a_name_without_letters_is_422(self, client, db, shop, rescue_on):
        assert _post(client, shop, item_name="!!").status_code == 422

    def test_a_description_on_a_bag_is_422(self, client, db, shop, rescue_on):
        assert _post(client, shop, item_description="תיאור של סל").status_code == 422


class TestOnePointOneDay:
    def test_a_bag_and_items_live_side_by_side(self, client, db, shop, rescue_on):
        assert _post(client, shop).status_code == 201
        assert _post(client, shop, item_name="עוגת גבינה").status_code == 201
        assert _post(client, shop, item_name="קיש תרד").status_code == 201
        assert len(_public(client)) == 3

    def test_still_one_bag_per_point_per_day(self, client, db, shop, rescue_on):
        assert _post(client, shop, item_name="עוגת גבינה").status_code == 201
        assert _post(client, shop).status_code == 201
        r = _post(client, shop)
        assert r.status_code == 409
        assert "סל פעיל" in r.json()["detail"]

    def test_items_are_capped_per_point_per_day(self, client, db, shop, rescue_on):
        for i in range(RESCUE_MAX_ITEMS_PER_POINT_DAY):
            assert _post(client, shop, item_name=f"פריט מספר {i}").status_code == 201
        r = _post(client, shop, item_name="פריט אחד יותר")
        assert r.status_code == 409
        assert str(RESCUE_MAX_ITEMS_PER_POINT_DAY) in r.json()["detail"]


def test_reason_check_literal_matches_the_model_and_schema():
    """The revision's hand-written CHECK is the model tuple and the wire
    Literal; `alembic check` does not diff CHECK conditions."""
    import pathlib
    import re
    import typing

    from app.models.models import RESCUE_REASONS
    from app.schemas.rescue import RescueReason

    src = next(pathlib.Path(__file__).parent.parent.glob(
        "backend/alembic/versions/*_e8a4c2f6b1d9_meh4421_rescue_single_item.py"
    )).read_text(encoding="utf-8")
    m = re.search(r"reason IN \(([^)]*)\)", src)
    assert m, "no reason CHECK literal in the revision"
    literal = tuple(v.strip().strip("'") for v in m.group(1).split(","))
    assert literal == RESCUE_REASONS
    assert typing.get_args(RescueReason) == RESCUE_REASONS
