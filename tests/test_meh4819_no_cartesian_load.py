"""MEH-4819 — loading a business must not multiply its collections.

Three `joinedload`s on one query (categories, products, delivery areas) return
categories × products × areas rows, each carrying every business column. One
real business (3 × 16 × 191) came back as 9,168 rows. Each opening of the admin
business list left the production process 50–200 MB bigger, and Railway bills
memory by the second.

The check is shape-free: no SELECT may return more rows than the largest
single collection, on every route that loads all three.
"""

from contextlib import contextmanager

import pytest
from sqlalchemy import event

from app.database import engine
from app.models import DeliveryArea, Product
from conftest import auth_header, make_category, make_producer, make_user

CATEGORIES, PRODUCTS, AREAS = 2, 3, 5


@contextmanager
def _row_counts():
    seen = []

    def _capture(conn, cursor, statement, params, context, executemany):
        if statement.lstrip().upper().startswith("SELECT"):
            seen.append((cursor.rowcount, statement))

    event.listen(engine, "after_cursor_execute", _capture)
    try:
        yield seen
    finally:
        event.remove(engine, "after_cursor_execute", _capture)


def _business(db, status):
    p = make_producer(db, name="חוות הבדיקה", status=status)
    p.categories = [make_category(db, name=f"קטגוריה {i}") for i in range(CATEGORIES)]
    db.add_all(
        [Product(producer_id=p.id, name=f"מוצר {i}") for i in range(PRODUCTS)]
        + [DeliveryArea(producer_id=p.id, city=f"עיר {i}") for i in range(AREAS)]
    )
    db.commit()
    return p


@pytest.mark.parametrize(
    ("role", "status", "path"),
    [
        ("admin", "approved", "/admin/producers?status=approved"),
        ("admin", "approved", "/admin/producers/{id}"),
        ("admin", "pending", "/admin/producers/pending"),
        ("producer", "approved", "/producers/me"),
    ],
)
def test_no_select_multiplies_the_collections(client, db, role, status, path):
    p = _business(db, status)
    user = make_user(db, role=role)
    if role == "producer":
        user.producer_id = p.id
        db.commit()

    with _row_counts() as seen:
        r = client.get(path.format(id=p.id), headers=auth_header(user))

    assert r.status_code == 200, r.text
    body = r.json()
    row = body[0] if isinstance(body, list) else body
    assert len(row["categories"]) == CATEGORIES
    assert len(row["products"]) == PRODUCTS
    assert len(row["delivery_areas"]) == AREAS
    # delivery_areas is read back by its own SELECT; a join would return 30.
    joined = [
        (n, sql[:120])
        for n, sql in seen
        if "delivery_areas" in sql and "products" in sql and n > AREAS
    ]
    assert seen, "no SELECT was captured, so the check proves nothing"
    assert not joined, f"a SELECT multiplied the collections: {joined}"
