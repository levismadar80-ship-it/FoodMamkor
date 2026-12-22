"""
MEH-903 / MEH-2273 — the three old producer columns are on their way out.

A deploy runs the migration while the previous server still answers. If that
server's SELECT names a dropped column, every business page and list fails until
it is replaced. So the columns are deferred first (this change) and dropped only
in a later release. This file goes away with the columns.
"""

import pytest
from sqlalchemy import event, select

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
