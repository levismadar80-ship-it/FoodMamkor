"""
Module:   test_meh4467_table_dates
Purpose:  The 66 older tables say when a row was made and last changed, and a
          row older than the columns says nothing instead of a made-up date.
Touches:  the test database only (rows, and one rolled-back DDL transaction).
Related:  backend/alembic/versions/20261224_0100_a6d2f8b4c1e7_meh4467_table_dates.py,
          tests/test_table_rules.py (a table without both dates fails there)
History:  MEH-4467 (creation)
"""

from datetime import timedelta

from _meh4467_alembic_ops import TestOps, load_revision
from conftest import make_category, make_producer
from sqlalchemy import text

from app.database import Base, engine
from app.models import AgentUsageDaily
from app.models.catalog import Product
from app.services import agent_usage
from app.utils.clock import utc_now

revision = load_revision("20261224_0100_a6d2f8b4c1e7_meh4467_table_dates.py")
LONG_AGO = utc_now() - timedelta(days=30)


def test_the_revision_and_the_models_name_the_same_columns():
    added = {(t, c) for t, columns in revision.COLUMNS.items() for c in columns}
    assert len(added) == 85
    mixin = {
        (t.name, c.name)
        for t in Base.metadata.sorted_tables
        for c in t.columns
        # Only a column added to a table that had rows is nullable with now().
        if c.name in ("created_at", "updated_at")
        and c.nullable
        and c.server_default is not None
    }
    assert added <= mixin


def test_an_old_row_stays_empty_and_a_new_one_is_dated(db, monkeypatch):
    producer_id = make_producer(db).id
    old, new = (make_category(db, name=n).id for n in ("ישן", "חדש"))
    db.commit()
    insert = text(
        "INSERT INTO producer_categories (producer_id, category_id) VALUES (:p, :c)"
    )
    dates = text(
        "SELECT category_id, created_at, updated_at FROM producer_categories "
        "WHERE producer_id = :p"
    )
    with engine.connect() as conn:
        trans = conn.begin()
        try:
            monkeypatch.setattr(revision, "op", TestOps(conn))
            revision.downgrade()
            conn.execute(insert, {"p": producer_id, "c": old})
            revision.upgrade()
            # A run cut short runs again.
            revision.upgrade()
            conn.execute(insert, {"p": producer_id, "c": new})
            rows = {r[0]: r[1:] for r in conn.execute(dates, {"p": producer_id})}
        finally:
            trans.rollback()
    assert rows[old] == (None, None)
    assert all(rows[new])


def test_a_change_moves_updated_at_and_not_created_at(db):
    product = Product(producer_id=make_producer(db).id, name="לחם")
    db.add(product)
    db.commit()
    assert product.created_at and product.updated_at
    product.created_at = product.updated_at = LONG_AGO
    db.commit()
    product.name = "לחם מחמצת"
    db.commit()
    assert product.created_at == LONG_AGO
    assert product.updated_at > LONG_AGO


def test_a_counter_row_is_dated_by_its_last_count(db):
    """An upsert does not run onupdate, so the service sets the date itself."""
    for _ in range(2):
        with agent_usage._pending_lock:
            agent_usage._pending[("customer", "tool", "meh4467")] += 1
        agent_usage.flush_if_due(force=True)
        row = db.query(AgentUsageDaily).filter_by(name="meh4467").one()
        db.refresh(row)
        if row.calls == 1:
            row.updated_at = LONG_AGO
            db.commit()
    assert row.calls == 2
    assert row.updated_at > LONG_AGO
