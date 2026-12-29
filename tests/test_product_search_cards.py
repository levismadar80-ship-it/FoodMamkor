"""Product results in search (14/12/2026, Sapir's buying-gaps list).

GET /search/products: «גבינת עיזים» lists goat cheese from several
businesses, at most two of one business, and says per card whether one tap
can put it in that business's cart (`can_add`), with the same answer the
business page gives (takes site orders, the product needs no choice).
"""

import uuid
from datetime import time

import pytest

from app.config import settings
from app.models.catalog import Product, ProductVariant
from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.services.product_search import CARDS_MAX, PER_BUSINESS
from tests.conftest import make_producer


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _shop(db, name, *, orders=False):
    producer = make_producer(db, name=name)
    if orders:
        producer.offers_delivery = True
        producer.delivery_fee = 20
        producer.delivery_nationwide = True
        db.add(
            ProducerOrderSettings(
                producer_id=producer.id, enabled=True, business_id_number="512345678"
            )
        )
        db.add(
            ProducerOrderWindow(
                producer_id=producer.id,
                weekday=0,
                start_time=time(10, 0),
                end_time=time(12, 0),
                fulfilment="delivery",
            )
        )
    db.commit()
    return producer


def _product(db, producer, name, **fields):
    product = Product(
        id=uuid.uuid4(), producer_id=producer.id, name=name, price_min=40, **fields
    )
    db.add(product)
    db.commit()
    return product


def _cards(client, q):
    resp = client.get("/search/products", params={"q": q})
    assert resp.status_code == 200, resp.text
    return resp.json()


def test_goat_cheese_from_several_businesses(client, db):
    farm = _shop(db, "חוות הגדי")
    dairy = _shop(db, "מחלבת הגליל")
    _product(db, farm, "גבינת עיזים רכה")
    _product(db, dairy, "גבינת עיזים בשמן זית")
    _product(db, dairy, "לבנה")

    cards = _cards(client, "גבינת עיזים")

    assert {c["producer_name"] for c in cards} == {"חוות הגדי", "מחלבת הגליל"}
    assert {c["name"] for c in cards} == {"גבינת עיזים רכה", "גבינת עיזים בשמן זית"}


def test_one_business_never_fills_the_row(client, db):
    big = _shop(db, "מחלבה גדולה")
    small = _shop(db, "משק קטן")
    for i in range(6):
        _product(db, big, f"גבינה {i}")
    _product(db, small, "גבינה צפתית")

    cards = _cards(client, "גבינה")

    by_shop = [c["producer_name"] for c in cards]
    assert by_shop.count("מחלבה גדולה") == PER_BUSINESS
    assert "משק קטן" in by_shop
    assert len(cards) <= CARDS_MAX


def test_a_name_match_comes_before_a_description_match(client, db):
    # Real case, production 14/12/2026: «גבינה» listed picnic boxes whose
    # description mentions cheese pastries before the cheeses.
    caterer = _shop(db, "ארוחות קטנות")
    dairy = _shop(db, "משק בורוכוב")
    _product(
        db,
        caterer,
        "מארז איריס, מארז פיקניק ל-4 אנשים",
        description="שש לחמניות, ארבעה מאפי גבינה וירק",
    )
    _product(db, dairy, "צפתית, גבינה מלוחה")

    names = [c["name"] for c in _cards(client, "גבינה")]

    # Alphabetical order alone would put «מארז» before «צפתית».
    assert names == ["צפתית, גבינה מלוחה", "מארז איריס, מארז פיקניק ל-4 אנשים"]


def test_drafts_and_pending_businesses_are_left_out(client, db):
    pending = make_producer(db, name="עסק ממתין", status="pending")
    shown = _shop(db, "עסק מאושר")
    _product(db, pending, "דבש פרחי בר")
    _product(db, shown, "דבש טיוטה", is_draft=True)
    _product(db, shown, "דבש אקליפטוס")

    assert [c["name"] for c in _cards(client, "דבש")] == ["דבש אקליפטוס"]


def test_can_add_only_when_one_tap_is_enough(client, db, flag_on):
    # One business per case: the row shows at most PER_BUSINESS of one business.
    plain = _product(db, _shop(db, "מאפיית הבוקר", orders=True), "לחם כוסמין")
    sized = _product(db, _shop(db, "מאפיית הגבעה", orders=True), "לחם שאור")
    db.add(ProductVariant(product_id=sized.id, name="גדול", position=0))
    _product(db, _shop(db, "מאפיית השוק", orders=True), "לחם לפי משקל", price_unit="kg")
    _product(db, _shop(db, "מאפיית הכפר", orders=True), "לחם אזל", in_stock=False)
    # A cake «from 250»: the price is settled with the business (T4).
    _product(db, _shop(db, "עוגות של נועה", orders=True), "לחם עוגה", price_max=400)
    _product(db, _shop(db, "מאפייה בלי הזמנות"), "לחם מחמצת")
    db.commit()

    can_add = {c["name"]: c["can_add"] for c in _cards(client, "לחם")}

    assert can_add[plain.name] is True
    assert can_add["לחם שאור"] is False  # a size to choose
    assert can_add["לחם לפי משקל"] is False  # weighed
    assert can_add["לחם אזל"] is False  # out of stock
    assert can_add["לחם עוגה"] is False  # a price range, not one price
    assert can_add["לחם מחמצת"] is False  # business takes no site orders


def test_nothing_can_be_added_while_site_orders_are_off(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", False, raising=False)
    takes = _shop(db, "מאפיית הבוקר", orders=True)
    _product(db, takes, "לחם כוסמין")

    assert [c["can_add"] for c in _cards(client, "לחם")] == [False]


def test_a_misspelt_word_is_corrected(client, db):
    shop = _shop(db, "משק הדבורים")
    _product(db, shop, "דבש")
    # Typed on the English layout: «sca» is «דבש».
    assert [c["name"] for c in _cards(client, "sca")] == ["דבש"]
    assert (
        _cards(client, "sca")
        and client.get("/search/products", params={"q": "sca", "as_typed": True}).json()
        == []
    )


def test_empty_query_is_empty(client, db):
    assert _cards(client, "  ") == []


def test_dropdown_products_unchanged(client, db):
    """GET /search still lists the same product hits after the move."""
    shop = _shop(db, "חקלאי הצפון")
    _product(db, shop, "שמן זית כתית")
    body = client.get("/search", params={"q": "שמן זית"}).json()
    assert [p["name"] for p in body["products"]] == ["שמן זית כתית"]


def test_a_card_carries_its_sizes_so_two_prices_do_not_read_as_one(client, db):
    dairy = _shop(db, "מחלבת הגליל")
    box = _product(db, dairy, "מארז גבינות")
    for name, price in (("קטן", 5500), ("גדול", 7500)):
        db.add(ProductVariant(product_id=box.id, name=name, price_agorot=price))
    db.commit()

    (card,) = _cards(client, "מארז גבינות")

    assert sorted(v["price_agorot"] for v in card["variants"]) == [5500, 7500]


def test_a_sold_out_product_is_marked(client, db):
    shop = _shop(db, "מאפיית הכפר")
    _product(db, shop, "לחם אזל", in_stock=False)
    sized = _product(db, _shop(db, "מאפיית הגבעה"), "לחם שאור")
    db.add(ProductVariant(product_id=sized.id, name="גדול", position=0, in_stock=False))
    _product(db, _shop(db, "מאפיית השוק"), "לחם כוסמין")
    db.commit()
    expected = {"לחם אזל": False, "לחם שאור": False, "לחם כוסמין": True}

    assert {c["name"]: c["in_stock"] for c in _cards(client, "לחם")} == expected
    hits = client.get("/search", params={"q": "לחם"}).json()["products"]
    assert {h["name"]: h["in_stock"] for h in hits} == expected


@pytest.mark.parametrize(
    "stored, typed",
    [
        ("ג׳חנון תימני", "ג'חנון"),
        ("ג'חנון תימני", "ג׳חנון"),
        ("ג'חנון תימני", "ג’חנון"),
        ("גחנון תימני", "ג'חנון"),
        ('עוגת ביס"לי', "ביס״לי"),
        ("עוגת ביס״לי", 'ביס"לי'),
        ("גבינת קוטג׳", "קוטג'"),
    ],
)
def test_any_geresh_finds_the_product(client, db, stored, typed):
    _product(db, _shop(db, "משק קטן"), stored)

    assert [c["name"] for c in _cards(client, typed)] == [stored]
