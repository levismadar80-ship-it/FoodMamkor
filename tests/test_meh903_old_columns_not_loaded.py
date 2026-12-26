"""
MEH-903 / MEH-2273 — the three old producer columns are on their way out.

A deploy runs the migration while the previous server still answers. If that
server's SELECT or INSERT names a dropped column, every business page, list and
signup fails until it is replaced. So the ORM first stops naming them (this
change) and they are dropped only in a later release. This file goes away with
the columns.
"""

import pytest
from sqlalchemy import event, select, text

from app.models.models import Producer
from tests.conftest import auth_header, make_producer, make_user

OLD = ("is_available_today", "availability_status", "delivery_cities")


@pytest.mark.parametrize("column", OLD)
def test_a_business_query_does_not_name_the_old_column(column):
    assert f"producers.{column}" not in str(select(Producer))


@pytest.mark.parametrize(
    "path", ["/producers", "/producers/{id}", "/producers/me", "/admin/producers"]
)
def test_the_main_reads_never_load_an_old_column(client, db, path):
    owner = make_user(
        db,
        email="o903@test.co.il",
        role="producer" if path.endswith("/me") else "admin",
    )
    producer = make_producer(db, delivery_cities=["חיפה"])
    owner.producer_id = producer.id
    db.commit()
    url, headers = path.format(id=producer.id), auth_header(owner)
    selects = []

    def seen(_conn, _cursor, statement, *_rest):
        if "FROM producers" in statement:
            selects.append(statement)

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", seen)
    try:
        res = client.get(url, headers=headers)
    finally:
        event.remove(engine, "before_cursor_execute", seen)
    assert res.status_code == 200, res.text
    assert any("producers.name" in s for s in selects), "no business was loaded"
    for column in OLD:
        assert not [s for s in selects if f"producers.{column}" in s]


def test_a_new_business_does_not_name_an_old_column(db):
    inserts = []

    def seen(_conn, _cursor, statement, *_rest):
        if statement.startswith("INSERT INTO producers "):
            inserts.append(statement)

    engine = db.get_bind()
    event.listen(engine, "before_cursor_execute", seen)
    try:
        producer = make_producer(db)
    finally:
        event.remove(engine, "before_cursor_execute", seen)
    assert inserts, "no business was written"
    # RETURNING included: SQLAlchemy asks for a mapped column's server default.
    for column in OLD:
        assert not [s for s in inserts if column in s]
    row = db.execute(
        text(
            "SELECT delivery_cities, is_available_today FROM producers WHERE id = :id"
        ),
        {"id": producer.id},
    ).one()
    assert tuple(row) == ([], False)
