"""GET /search/card-products (28/12/2026): the products on a large card's photos."""

import uuid
from datetime import timedelta

from sqlalchemy import event

from app.models.catalog import Product, ProductVariant
from app.utils.clock import utc_now
from tests.conftest import engine, make_producer

PHOTO = "https://res.cloudinary.com/demo/image/upload/a.jpg"


def _product(db, producer, name, **fields):
    values = {"price_min": 40, "image_url": PHOTO, **fields}
    product = Product(id=uuid.uuid4(), producer_id=producer.id, name=name, **values)
    db.add(product)
    db.commit()
    return product


def _names(client):
    resp = client.get("/search/card-products")
    assert resp.status_code == 200, resp.text
    return {r["producer_id"]: [p["name"] for p in r["products"]] for r in resp.json()}


def test_two_products_in_the_owners_order(client, db):
    bakery = make_producer(db, name="מאפיית הבוקר")
    _product(db, bakery, "שלישי", position=3)
    _product(db, bakery, "בלי מקום")
    _product(db, bakery, "ראשון", position=1)
    _product(db, bakery, "שני", position=2)
    assert _names(client) == {str(bakery.id): ["ראשון", "שני"]}


def test_only_what_can_be_shown_with_a_photo_and_a_price(client, db):
    shop = make_producer(db, name="חוות הגדי")
    _product(db, shop, "בלי תמונה", image_url=None)
    _product(db, shop, "תמונה ריקה", image_url="")
    _product(db, shop, "בלי מחיר", price_min=None)
    _product(db, shop, "אזל", in_stock=False)
    _product(db, shop, "טיוטה", is_draft=True)
    _product(db, shop, "הוסתר", hidden_by_admin_at=utc_now())
    waiting = make_producer(db, name="ממתין", status="pending")
    _product(db, waiting, "לא מאושר")
    assert _names(client) == {}
    _product(db, shop, "גבינה")
    assert _names(client) == {str(shop.id): ["גבינה"]}


def test_a_product_priced_by_size_brings_its_sizes(client, db):
    shop = make_producer(db, name="משק")
    honey = _product(db, shop, "דבש", price_min=None)
    db.add(ProductVariant(product_id=honey.id, name="קטן", price_agorot=2500))
    db.add(ProductVariant(product_id=honey.id, name="גדול", price_agorot=6000))
    db.commit()
    [row] = client.get("/search/card-products").json()
    prices = {v["price_agorot"] for v in row["products"][0]["variants"]}
    assert prices == {2500, 6000}


def test_a_size_that_is_sold_out_does_not_lend_its_price(client, db):
    shop = make_producer(db, name="משק")
    honey = _product(db, shop, "דבש", price_min=None)
    sizes = [
        ProductVariant(
            product_id=honey.id, name="קטן", price_agorot=2500, in_stock=False
        ),
        ProductVariant(product_id=honey.id, name="גדול"),
    ]
    db.add_all(sizes)
    db.commit()
    assert _names(client) == {}
    sizes[0].in_stock = True
    db.commit()
    assert _names(client) == {str(shop.id): ["דבש"]}


def test_queries_do_not_grow_with_products(client, db):
    shop = make_producer(db, name="משק")
    _product(db, shop, "אחד")

    def count():
        seen = []

        def hook(*args):
            seen.append(args[2])

        event.listen(engine, "before_cursor_execute", hook)
        try:
            _names(client)
        finally:
            event.remove(engine, "before_cursor_execute", hook)
        return len(seen)

    one = count()
    for i in range(6):
        _product(db, shop, f"מוצר {i}")
    assert count() == one


def test_sold_out_products_first_do_not_hide_the_next(client, db):
    shop = make_producer(db, name="מאפיית הערב")
    for i in range(3):
        _product(db, shop, f"אזל {i}", position=i, in_stock=False)
    _product(db, shop, "יש", position=5)
    assert _names(client) == {str(shop.id): ["יש"]}


def test_a_running_sale_comes_with_the_product(client, db):
    shop = make_producer(db, name="מחלבה")
    now = utc_now()
    _product(
        db,
        shop,
        "גבינה במבצע",
        position=1,
        sale_price_agorot=3000,
        sale_started_at=now - timedelta(days=1),
        sale_ends_at=now + timedelta(days=2),
    )
    _product(db, shop, "יוגורט", position=2)
    [row] = client.get("/search/card-products").json()
    on_sale, regular = row["products"]
    assert on_sale["sale"]["price_agorot"] == 3000
    assert regular["sale"] is None


def test_each_business_says_who_sells_and_each_product_has_its_id(client, db):
    shop = make_producer(db, name="מאפיית הבוקר", city="חיפה")
    shop.slug = "haboker"
    wine = _product(db, shop, "יין אדום", contains_alcohol=True)
    [row] = client.get("/search/card-products").json()
    assert (row["producer_name"], row["producer_slug"], row["producer_city"]) == (
        "מאפיית הבוקר",
        "haboker",
        "חיפה",
    )
    assert row["products"][0]["id"] == str(wine.id)
    assert row["products"][0]["contains_alcohol"] is True


def test_what_the_personal_match_orders_by_is_what_the_owner_declared(client, db):
    shop = make_producer(db, name="מאפיית הבוקר")
    _product(
        db,
        shop,
        "עוגת טחינה",
        position=1,
        is_lactose_free=True,
        allergens=["sesame"],
        may_contain=["peanuts"],
    )
    _product(db, shop, "לחם", position=2)
    [row] = client.get("/search/card-products").json()
    cake, bread = row["products"]
    assert cake["is_lactose_free"] is True
    assert (cake["allergens"], cake["may_contain"]) == (["sesame"], ["peanuts"])
    # «לא ציין» stays apart from «אין».
    assert (bread["allergens"], bread["no_allergens"]) == (None, False)


def test_a_town_keeps_who_is_there_and_who_delivers_there(client, db):
    here = make_producer(db, name="כאן", city="באר שבע")
    delivers = make_producer(
        db, name="מגיע לבאר שבע", city="חיפה", delivery_cities=["באר שבע"]
    )
    far = make_producer(db, name="רחוק", city="חיפה")
    for shop in (here, delivers, far):
        _product(db, shop, "גבינה")
    resp = client.get("/search/card-products", params={"city": "באר שבע"})
    assert {r["producer_name"] for r in resp.json()} == {"כאן", "מגיע לבאר שבע"}
    assert len(client.get("/search/card-products", params={"city": " "}).json()) == 3
