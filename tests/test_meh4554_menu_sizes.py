"""MEH-4554 — a product sold in sizes, read from a menu, publishes as one
product with its sizes (product_variants), not as one price with the sizes
left in the description.

Real data (10/12/2026, live pages): yamit-desserts lists «מארז 6 יח': 50 ₪ ·
מארז 8 יח': 60 ₪» in a description with one stored price of 50; meshek61
sells «שמן זית» as «500 מ"ל - 5 ליטר» at 49–300 with no size to pick, so
get_order_menu marks the price an estimate. The model is never called here;
`to_rows` gets the shape the reading schema asks for.
"""

import uuid
from decimal import Decimal

from app.models import Product
from app.models.catalog import ProductVariant
from app.services import menu_reader
from tests.conftest import auth_header, make_producer, make_user


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user, producer


def _item(**kw):
    base = {
        "name": "מארז מקרונים",
        "description": None,
        "section": None,
        "price_min": 50,
        "price_max": 60,
        "unit": "unit",
        "uncertain_fields": [],
        "sizes": [],
    }
    return {**base, **kw}


YAMIT_SIZES = [{"name": "מארז 6 יח'", "price": 50}, {"name": "מארז 8 יח'", "price": 60}]
OIL_SIZES = [
    {"name": '500 מ"ל', "price": 49},
    {"name": "1 ליטר", "price": 85},
    {"name": "5 ליטר", "price": 300},
]


# --- reading ------------------------------------------------------------------


def test_the_reading_schema_asks_for_sizes_with_their_own_price():
    item = menu_reader._SCHEMA["properties"]["items"]["items"]  # type: ignore[index]
    assert "sizes" in item["required"]
    size = item["properties"]["sizes"]["items"]
    assert set(size["required"]) == {"name", "price"}


def test_rows_keep_each_size_and_its_price():
    (row,) = menu_reader.to_rows([_item(sizes=YAMIT_SIZES)])
    assert [(v.name, v.price) for v in row.variants] == [
        ("מארז 6 יח'", Decimal("50")),
        ("מארז 8 יח'", Decimal("60")),
    ]


def test_the_product_price_spans_its_sizes_whatever_the_model_put_there():
    (row,) = menu_reader.to_rows([_item(price_min=49, price_max=None, sizes=OIL_SIZES)])
    assert (row.price_min, row.price_max) == (Decimal("49"), Decimal("300"))


def test_a_single_size_is_not_a_choice():
    (row,) = menu_reader.to_rows([_item(price_max=None, sizes=YAMIT_SIZES[:1])])
    assert row.variants == []


def test_a_size_with_an_unreadable_price_is_kept_and_flagged():
    sizes = [{"name": "קטן", "price": 40}, {"name": "גדול", "price": None}]
    (row,) = menu_reader.to_rows([_item(sizes=sizes)])
    assert [(v.name, v.price) for v in row.variants] == [
        ("קטן", Decimal("40")),
        ("גדול", None),
    ]
    assert "price" in row.uncertain


def test_sizes_are_capped_and_named_within_the_variant_limits():
    sizes = [{"name": f"גודל {i} " + "א" * 60, "price": 10 + i} for i in range(14)]
    (row,) = menu_reader.to_rows([_item(sizes=sizes)])
    assert len(row.variants) == 10
    assert all(len(v.name) <= 40 for v in row.variants)


def test_duplicate_and_blank_size_names_are_dropped():
    sizes = [
        {"name": "קטן", "price": 40},
        {"name": " קטן ", "price": 45},
        {"name": "  ", "price": 50},
        {"name": "גדול", "price": 60},
    ]
    (row,) = menu_reader.to_rows([_item(sizes=sizes)])
    assert [v.name for v in row.variants] == ["קטן", "גדול"]


def test_a_row_without_sizes_reads_as_before():
    (row,) = menu_reader.to_rows([_item(price_max=None, sizes=[])])
    assert row.variants == [] and row.price_min == Decimal("50")


def test_an_answer_without_the_sizes_key_still_reads():
    item = _item(price_max=None)
    del item["sizes"]
    (row,) = menu_reader.to_rows([item])
    assert row.variants == []


# --- publishing -----------------------------------------------------------------


def test_publish_creates_the_sizes_as_variants_in_menu_order(client, db):
    user, producer = _owner(db)
    body = {
        "products": [
            {
                "name": "מארז מקרונים",
                "price_min": 50,
                "price_max": 60,
                "variants": [
                    {"name": "מארז 6 יח'", "price": 50},
                    {"name": "מארז 8 יח'", "price": 60},
                ],
            }
        ]
    }
    r = client.post(
        "/producers/me/menu-import/publish", json=body, headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    product = db.query(Product).filter(Product.producer_id == producer.id).one()
    rows = (
        db.query(ProductVariant)
        .filter(ProductVariant.product_id == product.id)
        .order_by(ProductVariant.position)
        .all()
    )
    assert [(v.name, v.price_agorot, v.position) for v in rows] == [
        ("מארז 6 יח'", 5000, 0),
        ("מארז 8 יח'", 6000, 1),
    ]


def test_publish_keeps_a_size_without_a_price_at_the_product_price(client, db):
    user, producer = _owner(db)
    body = {
        "products": [
            {
                "name": "עוגת גבינה",
                "price_min": 90,
                "variants": [
                    {"name": "קטנה", "price": None},
                    {"name": "גדולה", "price": 140},
                ],
            }
        ]
    }
    r = client.post(
        "/producers/me/menu-import/publish", json=body, headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    product = db.query(Product).filter(Product.producer_id == producer.id).one()
    prices = {v.name: v.price_agorot for v in product.variants}
    assert prices == {"קטנה": None, "גדולה": 14000}


def _publish(client, user, sizes, price_min=10):
    body = {
        "products": [{"name": "שמן זית", "price_min": price_min, "variants": sizes}]
    }
    return client.post(
        "/producers/me/menu-import/publish", json=body, headers=auth_header(user)
    )


def _variants_error(r):
    assert r.status_code == 422, r.text
    # Not the «field the menu never sends» refusal: the size itself was read
    # and refused (before MEH-4554 every `variants` body failed that way).
    assert "fields the menu never sends" not in str(r.json())
    return [
        e
        for e in r.json()["detail"]
        if "variants" in e.get("loc", []) or "variants" in str(e)
    ]


def test_publish_takes_ten_sizes_and_refuses_eleven(client, db):
    user, producer = _owner(db)
    ten = [{"name": f"גודל {i}", "price": 10 + i} for i in range(10)]
    assert _publish(client, user, ten).status_code == 201
    eleven = [{"name": f"מידה {i}", "price": 10 + i} for i in range(11)]
    assert _variants_error(_publish(client, user, eleven))


def test_publish_takes_a_one_shekel_size_and_refuses_a_free_one(client, db):
    user, _ = _owner(db)
    assert (
        _publish(
            client,
            user,
            [{"name": "טעימה", "price": 1}, {"name": "ליטר", "price": 85}],
            1,
        ).status_code
        == 201
    )
    r = _publish(
        client, user, [{"name": "חינם", "price": 0}, {"name": "חצי ליטר", "price": 85}]
    )
    assert _variants_error(r)


def test_publish_refuses_a_size_name_with_no_letter_or_digit(client, db):
    user, _ = _owner(db)
    assert _variants_error(
        _publish(
            client, user, [{"name": "!!!", "price": 20}, {"name": "גדול", "price": 30}]
        )
    )


def test_publish_refuses_the_same_size_twice(client, db):
    user, producer = _owner(db)
    r = _publish(
        client, user, [{"name": "קטן", "price": 20}, {"name": " קטן", "price": 30}]
    )
    # The refusal is of the product, so `loc` stops there, and an answer no
    # longer repeats what was sent (MEH-4891). The message is the size rule's.
    assert r.status_code == 422, r.text
    [error] = r.json()["detail"]
    assert error["loc"] == ["body", "products", 0]
    assert "אותה אפשרות מופיעה פעמיים" in error["msg"]
    assert db.query(Product).filter(Product.producer_id == producer.id).count() == 0


def test_publish_refuses_a_price_finer_than_an_agora(client, db):
    user, _ = _owner(db)
    assert _variants_error(
        _publish(
            client,
            user,
            [{"name": "קטן", "price": 49.999}, {"name": "גדול", "price": 60}],
        )
    )


def test_rows_drop_a_size_named_only_by_symbols_or_emoji():
    sizes = [
        {"name": "🎁", "price": 40},
        {"name": "קטן 🎁", "price": 45},
        {"name": "גדול", "price": 60},
    ]
    (row,) = menu_reader.to_rows([_item(sizes=sizes)])
    assert [v.name for v in row.variants] == ["קטן", "גדול"]


def test_rows_with_no_readable_size_price_are_flagged():
    sizes = [{"name": "קטן", "price": None}, {"name": "גדול", "price": None}]
    (row,) = menu_reader.to_rows([_item(price_min="abc", price_max=None, sizes=sizes)])
    assert row.price_min is None and "price" in row.uncertain


def test_publish_sends_size_names_to_moderation(client, db, monkeypatch):
    from app.routers import menu_import as route

    seen = {}

    def fake_check(_bg, _producer, _product, texts, _is_test):
        seen.update(texts)

    monkeypatch.setattr(route.approved_edit, "check_product", fake_check)
    user, _ = _owner(db)
    body = {
        "products": [
            {
                "name": "מארז מקרונים",
                "price_min": 50,
                "variants": [
                    {"name": "מארז 6 יח'", "price": 50},
                    {"name": "מארז 8 יח'", "price": 60},
                ],
            }
        ]
    }
    r = client.post(
        "/producers/me/menu-import/publish", json=body, headers=auth_header(user)
    )
    assert r.status_code == 201, r.text
    assert "מארז 8 יח'" in "\n".join(seen.values())
