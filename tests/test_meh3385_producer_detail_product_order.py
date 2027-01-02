"""MEH-3385 — the business page's products come back in the owner's order.

Rulings 17/11 §א12: the detail endpoints moved from three collection
`joinedload`s (a cartesian product of categories × products × delivery areas)
to `selectinload`. A separate SELECT carries no ORDER BY of its own, so the
order is pinned on the relationship: `position` first, unplaced products last.

The rows are inserted in the OPPOSITE order of their positions, with an
unplaced product first, so insertion (heap) order cannot pass for the owner's
order. Products with no position follow, in the order they were added
(MEH-4467): the frontend keeps API order for them
(frontend/lib/product-display-order.js:29), and without a last word here the
database returned them as it liked, so an edit moved them on the page.
"""

import re
from datetime import timedelta
from pathlib import Path

from sqlalchemy import event

from app.database import engine
from app.models import Product
from app.utils.clock import utc_now
from tests.conftest import auth_header, make_category, make_producer, make_user


def _seed(db):
    producer = make_producer(
        db,
        images=["https://res.cloudinary.com/x/image/upload/v1/a.jpg"],
        category=make_category(db),
        delivery_cities=["חיפה", "עכו"],
    )
    producer.slug = "meh-3385-order"  # make_producer sets none
    rows = [
        Product(producer_id=producer.id, name="בלי מקום א", price_min=10),
        Product(producer_id=producer.id, name="שלישי", price_min=10, position=2),
        Product(producer_id=producer.id, name="שני", price_min=10, position=1),
        Product(producer_id=producer.id, name="בלי מקום ב", price_min=10),
        Product(producer_id=producer.id, name="ראשון", price_min=10, position=0),
        # MEH-2312 draft gate, kept through the MEH-3385 merge: position 0
        # would sort it first if the relationship ever lost its is_draft
        # clause, and every order assertion below would see it.
        Product(
            producer_id=producer.id, name="טיוטה", price_min=10, position=0, is_draft=True
        ),
    ]
    for row in rows:  # one flush each: heap order = this list's order
        db.add(row)
        db.flush()
    db.commit()
    db.refresh(producer)
    return producer


def _names(body):
    return [p["name"] for p in body["products"]]


def _assert_owner_order(names):
    assert "טיוטה" not in names, names
    assert names[:3] == ["ראשון", "שני", "שלישי"], names
    assert names[3:] == ["בלי מקום א", "בלי מקום ב"], names


def test_detail_by_id_returns_products_in_position_order(client, db):
    producer = _seed(db)
    res = client.get(f"/producers/{producer.id}")
    assert res.status_code == 200, res.text
    _assert_owner_order(_names(res.json()))


def test_detail_by_slug_returns_products_in_position_order(client, db):
    producer = _seed(db)
    res = client.get(f"/producers/by-slug/{producer.slug}")
    assert res.status_code == 200, res.text
    _assert_owner_order(_names(res.json()))


def test_detail_does_not_multiply_rows_across_collections(client, db):
    """The cartesian is gone: no SELECT joins products to the other two
    collections, and the response carries each child exactly once."""
    producer = _seed(db)
    statements: list[str] = []

    def _record(conn, cursor, statement, *args):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", _record)
    try:
        body = client.get(f"/producers/{producer.id}").json()
    finally:
        event.remove(engine, "before_cursor_execute", _record)

    assert len(body["products"]) == 5
    assert len(body["delivery_areas"]) == 2
    joined = [
        s for s in statements
        if "FROM producers" in s and "JOIN products" in s and "JOIN delivery_areas" in s
    ]
    assert joined == [], joined[0][:400] if joined else ""


def test_unplaced_products_keep_the_order_they_were_added(client, db):
    """No position at all, as in most businesses. The row that was added first
    is written last and under the last name, so neither the heap nor the
    alphabet can pass for the order they were added."""
    producer = make_producer(db, category=make_category(db))
    user = make_user(db, role="producer")
    user.producer_id = producer.id
    start = utc_now() - timedelta(days=3)
    wanted = ["שלישי בשם", "אחרון", "אמצע"]
    for i in (2, 1, 0):
        db.add(
            Product(
                producer_id=producer.id,
                name=wanted[i],
                price_min=10,
                created_at=start + timedelta(hours=i),
            )
        )
        db.flush()
    db.commit()

    page = client.get(f"/producers/{producer.id}")
    mine = client.get("/producers/me/products", headers=auth_header(user))
    assert _names(page.json()) == wanted
    assert [p["name"] for p in mine.json()] == wanted


_ORDERED_ALONE = re.compile(r"order_by\([^)]*\bProduct\.position\b")


def test_no_query_orders_products_its_own_way():
    """Product.shop_order is the one order; the page, her dashboard, the order
    sheet and the cards each had their own, and two had no last word."""
    assert _ORDERED_ALONE.search(".order_by(Product.position)")  # control
    app = Path(__file__).resolve().parents[1] / "backend" / "app"
    found = [
        str(f.relative_to(app))
        for f in app.rglob("*.py")
        if _ORDERED_ALONE.search(f.read_text(encoding="utf-8"))
    ]
    assert found == []
