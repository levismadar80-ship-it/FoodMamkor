"""MEH-4421 — «התפנה היום»: a single named item beside the surprise bag.

Behaviour, through the real routes: who may name which product, where the
struck regular price comes from (the product, never the client), how many
offers one pickup point carries on one day, and what the public list shows.
The six business shapes of the plan (project files
ready-today/single-item-plan.md) are the cases below.
"""

from decimal import Decimal
from unittest.mock import patch

import pytest
from conftest import auth_header, make_producer, make_user
from test_meh3247_own_uploads_only import _own_url
from test_rescue import _offer_payload, rescue_on, shop  # noqa: F401 (fixtures)

from app.models.models import RESCUE_MAX_ITEMS_PER_POINT_DAY, Product
from app.api_errors import detail_text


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
        assert r.json()["detail"]["code"] == "rescue_item_product_not_found"

    def test_a_product_with_alcohol_is_refused(self, client, db, shop, rescue_on):
        """MEH-4467: a reservation asks nobody's age and checks no licence."""
        wine = _product(db, shop["producer"], name="יין אדום", contains_alcohol=True)
        r = _post(client, shop, product_id=str(wine.id))
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "rescue_item_alcohol"
        assert _public(client) == []

    def test_an_item_marked_as_alcohol_later_is_not_reservable(
        self, client, db, shop, rescue_on
    ):
        cake = _product(db, shop["producer"], name="עוגת רום")
        offer_id = _post(client, shop, product_id=str(cake.id), price_agorot=2000).json()["id"]
        assert len(_public(client)) == 1
        cake.contains_alcohol = True
        db.commit()
        assert _public(client) == []
        buyer = make_user(db)
        r = client.post(
            "/rescue/orders", json={"offer_id": offer_id, "qty": 1}, headers=auth_header(buyer)
        )
        assert r.status_code == 409, r.text
        assert r.json()["detail"]["code"] == "rescue_bag_not_active"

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
    def test_cancelled_cake_keeps_the_regular_price_the_business_typed(
        self, client, db, shop, rescue_on
    ):
        """Konditoria: a cancelled birthday cake, not on the list. Since Sapir
        13/12 («טוב שנשאר») the business may type its regular price."""
        r = _post(
            client, shop, item_name="עוגת יום הולדת", item_description="שוקולד, קוטר 22, כיתוב מזל טוב",
            item_image_url=_own_url(shop["owner"]), reason="cancelled_order",
            qty_total=1, price_agorot=6000, value_min_agorot=12000,
        )
        assert r.status_code == 201, r.text
        body = r.json()
        assert body["value_min_agorot"] == 12000 and body["value_max_agorot"] == 12000
        assert body["product_id"] is None
        row = _public(client)[0]
        assert row["item_description"] == "שוקולד, קוטר 22, כיתוב מזל טוב"
        # Not declared, never "declared none".
        assert row["allergens"] is None

    @pytest.mark.parametrize(
        ("value_min", "value_max"),
        [(6000, None), (5000, None), (8000, 12000), (None, None)],
        ids=["equal-to-price", "below-price", "a-range", "not-typed"],
    )
    def test_a_typed_price_that_strikes_nothing_or_is_a_range_is_dropped(
        self, client, db, shop, rescue_on, value_min, value_max
    ):
        r = _post(
            client, shop, item_name="מגש בורקס", qty_total=1, price_agorot=6000,
            value_min_agorot=value_min, value_max_agorot=value_max,
        )
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] is None
        assert r.json()["value_max_agorot"] is None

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
        assert r.json()["detail"]["code"] == "rescue_active_bag_exists"
        assert "סל פעיל" in detail_text(r.json()["detail"])

    def test_items_are_capped_per_point_per_day(self, client, db, shop, rescue_on):
        for i in range(RESCUE_MAX_ITEMS_PER_POINT_DAY):
            assert _post(client, shop, item_name=f"פריט מספר {i}").status_code == 201
        r = _post(client, shop, item_name="פריט אחד יותר")
        assert r.status_code == 409
        detail = r.json()["detail"]
        assert detail["code"] == "rescue_items_cap"
        assert str(RESCUE_MAX_ITEMS_PER_POINT_DAY) in detail["message"]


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


def _seed_item(db, location, **over):
    from datetime import timedelta

    from app.models.models import RescueOffer
    from app.utils.clock import israel_today, utc_now

    now = utc_now()
    fields = {
        "producer_location_id": location.id, "date": israel_today(),
        "qty_total": 1, "qty_left": 1, "price_agorot": 4000,
        "pickup_start": now + timedelta(hours=1), "pickup_end": now + timedelta(hours=3),
        "cancel_until": now + timedelta(minutes=30), "status": "active",
        "item_name": "עוגת גבינה",
    }
    fields.update(over)
    offer = RescueOffer(**fields)
    db.add(offer)
    db.commit()
    db.refresh(offer)
    return offer


def test_db_check_refuses_an_unknown_reason(db, shop):
    """The CHECK itself, not only its spelling in the revision."""
    import pytest
    from sqlalchemy.exc import IntegrityError

    with pytest.raises(IntegrityError):
        _seed_item(db, shop["location"], reason="bogus")
    db.rollback()


class TestReviewFixes:
    """Findings of the rule-5a review (MEH-4421), each red on the code before."""

    def test_a_typed_name_never_rides_on_the_products_struck_price(
        self, client, db, shop, rescue_on
    ):
        cake = _product(db, shop["producer"], name="עוגת גבינה שלמה",
                        price_min=Decimal("140.00"), price_max=Decimal("140.00"))
        r = _post(client, shop, product_id=str(cake.id), item_name="חצי עוגה בלבד",
                  price_agorot=4000)
        assert r.status_code == 201, r.text
        assert r.json()["item_name"] == "עוגת גבינה שלמה"
        assert r.json()["value_min_agorot"] == 14000

    def test_a_draft_product_is_not_found(self, client, db, shop, rescue_on):
        draft = _product(db, shop["producer"], is_draft=True)
        r = _post(client, shop, product_id=str(draft.id), price_agorot=1000)
        assert r.status_code == 404

    def test_no_struck_price_when_the_item_costs_the_regular_price(
        self, client, db, shop, rescue_on
    ):
        loaf = _product(db, shop["producer"])  # 32 ₪
        r = _post(client, shop, product_id=str(loaf.id), price_agorot=3200)
        assert r.status_code == 201, r.text
        assert r.json()["value_min_agorot"] is None

    def test_another_users_photo_is_refused(self, client, db, shop, rescue_on):
        from conftest import make_user

        other_owner = make_user(db, email="other-owner@example.com", role="producer")
        r = _post(client, shop, item_name="עוגת שוקולד",
                  item_image_url=_own_url(other_owner))
        assert r.status_code == 403, r.text

    def test_an_item_neither_blocks_nor_is_cancelled_by_the_routine(self, db, shop):
        from app.services.rescue_routine_writes import routine_bag_to_skip
        from app.services.rescue_schedule import _has_offer, cancelled_days_in_reach
        from app.utils.clock import israel_today, utc_now

        today = israel_today()
        item = _seed_item(db, shop["location"])
        assert not _has_offer(db, shop["location"].id, today)
        item.status = "cancelled"
        db.commit()
        assert today not in cancelled_days_in_reach(db, shop["location"].id, today)
        item.status = "active"
        shop["location"].rescue_schedule = {
            "weekdays": 127, "pickup_start": "18:00", "pickup_end": "20:00",
            "cancel_minutes": 30, "qty": 3, "price_agorot": 1500,
            "value_min_agorot": None, "value_max_agorot": None,
            "paused": False, "skip_dates": [],
        }
        db.commit()
        assert routine_bag_to_skip(db, shop["location"], today, utc_now(), True) is None


class TestItemTextModeration:
    """MEH-4242 · MEH-4421: an item's name and description are public text, so
    they get the same AI check as every other public text, before any write."""

    MODERATE = "app.services.approved_edit_moderation.moderate"
    NOTIFY = "app.services.approved_edit_moderation.notify_admin_content_edit"

    def test_rejected_item_text_is_422_and_nothing_is_published(
        self, client, db, shop, rescue_on
    ):
        shop["producer"].status = "approved"
        db.commit()
        with patch(self.MODERATE, return_value="REJECTED") as ai, patch(self.NOTIFY):
            r = _post(
                client, shop, item_name="עוגת גבינה שלמה",
                item_description="קוטר 22 ס״מ", price_agorot=6000,
            )
        assert r.status_code == 422, r.text
        assert ai.call_args.args == (
            {"item_name": "עוגת גבינה שלמה", "item_description": "קוטר 22 ס״מ"},
            "rescue_item_content",
        )
        assert _public(client) == []

    def test_a_bag_costs_no_ai_call(self, client, db, shop, rescue_on):
        shop["producer"].status = "approved"
        db.commit()
        with patch(self.MODERATE, return_value="APPROVED") as ai:
            r = _post(client, shop)
        assert r.status_code == 201, r.text
        ai.assert_not_called()
