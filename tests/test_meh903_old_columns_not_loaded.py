"""
Module:   test_meh903_old_columns_not_loaded
Purpose:  The three old producer columns are gone from the table, the revision
          that drops them keeps every business row, and its way back gives a
          table that the release before it can write to.
Touches:  the test database only, in one rolled-back transaction.
Related:  backend/alembic/versions/20261229_0900_8ec6d047f15a_meh903_drop_old_producer_columns.py
          · docs/MIGRATIONS.md (the release-earlier step this file used to hold)
History:  MEH-903 / MEH-2273 (creation: the ORM stops naming them; then the drop)
"""

import pytest
from _meh4467_alembic_ops import TestOps, load_revision
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.database import engine
from app.models.models import Producer
from tests.conftest import make_producer

OLD = {"is_available_today", "availability_status", "delivery_cities"}
CHECK = "delivery_nationwide_xor_cities"
revision = load_revision(
    "20261229_0900_8ec6d047f15a_meh903_drop_old_producer_columns.py"
)


def _held(conn) -> tuple[set[str], bool]:
    """(which old columns the table has, whether it has the CHECK)"""
    columns = conn.execute(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = 'producers'"
        )
    ).scalars()
    check = conn.execute(
        text(
            "SELECT count(*) FROM pg_constraint "
            "WHERE conname = :c AND conrelid = 'producers'::regclass"
        ),
        {"c": CHECK},
    ).scalar_one()
    return OLD & set(columns), bool(check)


@pytest.fixture
def conn(db, monkeypatch):
    make_producer(db, name="משק העמודות", delivery_cities=["חיפה"])
    db.commit()  # the session holds no lock while the shape changes
    with engine.connect() as c:
        trans = c.begin()
        monkeypatch.setattr(revision, "op", TestOps(c))
        try:
            yield c
        finally:
            trans.rollback()


def test_the_model_has_no_old_column():
    assert not OLD & set(Producer.__table__.c.keys())
    assert CHECK not in {c.name for c in Producer.__table__.constraints}


def test_back_and_forward_keeps_the_businesses(conn):
    assert _held(conn) == (set(), False)
    revision.downgrade()
    assert _held(conn) == (OLD, True)
    row = "SELECT delivery_cities, is_available_today, availability_status FROM producers"
    assert conn.execute(text(row)).all() == [([], False, None)]
    revision.upgrade()
    assert _held(conn) == (set(), False)
    names = conn.execute(text("SELECT name FROM producers")).scalars().all()
    assert names == ["משק העמודות"]


def test_the_way_back_restores_the_check_too(conn):
    revision.downgrade()
    with pytest.raises(IntegrityError, match=CHECK):
        conn.execute(
            text(
                "UPDATE producers SET offers_delivery = true, "
                "delivery_nationwide = true, delivery_cities = '{חיפה}'"
            )
        )


def test_a_business_page_answers_without_them(client, db):
    producer = make_producer(db, delivery_cities=["חיפה"])
    body = client.get(f"/producers/{producer.id}").json()
    assert body["id"] == str(producer.id)
    assert not OLD & set(body)
