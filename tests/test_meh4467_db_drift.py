"""
Module:   test_meh4467_db_drift
Purpose:  A database shaped like staging was on 23/12/2026 comes out of the
          revision with the shape the migrations build, and one that already
          has that shape is left as it is.
Touches:  the test database only, in one rolled-back transaction.
Related:  backend/alembic/versions/20261224_0000_e5a9c3d7f1b4_meh4467_db_drift.py
History:  MEH-4467 (creation)
"""

import pytest
from _meh4467_alembic_ops import TestOps, load_revision
from sqlalchemy import create_engine, text
from sqlalchemy.pool import NullPool

from app.database import engine

revision = load_revision("20261224_0000_e5a9c3d7f1b4_meh4467_db_drift.py")
TABLES = ("category_requests", "producer_whatsapp_clicks", "producers")
TABLES += ("search_queries", "users")

# What staging held that the migrations do not build.
DRIFT = (
    "DROP INDEX ix_producer_whatsapp_clicks_user_id",
    "DROP INDEX ix_users_email_verify_token",
    "DROP INDEX ix_users_last_active_at",
    "CREATE INDEX idx_category_requests_status ON category_requests (status)",
    "CREATE INDEX idx_producers_lat_lng ON producers (lat, lng)",
    "CREATE UNIQUE INDEX ix_producers_slug ON producers (slug)",
    "ALTER TABLE producers ALTER COLUMN availability_status SET DEFAULT 'available'",
    # Nothing writes this one, so without its default NOT NULL would refuse a row.
    "ALTER TABLE producers ALTER COLUMN availability_status SET NOT NULL",
    "ALTER TABLE producers ALTER COLUMN delivery_nationwide SET DEFAULT false",
    "ALTER TABLE producers ALTER COLUMN has_physical_location SET DEFAULT true",
    "ALTER TABLE producers ALTER COLUMN kashrut_badges SET DEFAULT '{}'",
    "ALTER TABLE producers ALTER COLUMN offers_delivery SET DEFAULT false",
    "ALTER TABLE producers ALTER COLUMN primary_contact_method SET DEFAULT 'whatsapp'",
    "ALTER TABLE producers ALTER COLUMN opening_hours TYPE text",
    "ALTER TABLE search_queries ALTER COLUMN id SET DEFAULT gen_random_uuid()",
    "ALTER TABLE search_queries ALTER COLUMN results_count SET DEFAULT 0",
    "ALTER TABLE search_queries ALTER COLUMN searched_at SET DEFAULT now()",
    # An index build that was cut short: there by name, used by nothing.
    "UPDATE pg_index SET indisvalid = false "
    "WHERE indexrelid = 'ix_users_reset_token'::regclass",
)


def _shape(conn) -> set[tuple]:
    params = {"t": list(TABLES)}
    columns = conn.execute(
        text(
            "SELECT table_name, column_name, data_type, column_default, is_nullable "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = ANY(:t)"
        ),
        params,
    )
    indexes = conn.execute(
        text(
            "SELECT c.relname, pg_get_indexdef(i.indexrelid), i.indisvalid "
            "FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid "
            "WHERE i.indrelid::regclass::text = ANY(:t)"
        ),
        params,
    )
    return {tuple(r) for r in columns} | {tuple(r) for r in indexes}


@pytest.fixture
def conn(db, monkeypatch):
    db.commit()  # the session holds no lock while the shape changes
    # Opened with the 5 s of alembic/env.py, so RESET has the same value to go to.
    deploy = create_engine(
        engine.url, connect_args={"options": "-c lock_timeout=5s"}, poolclass=NullPool
    )
    with deploy.connect() as c:
        trans = c.begin()
        # The table as it was at this revision: 8ec6d047f15a dropped the column later.
        c.execute(
            text("ALTER TABLE producers ADD COLUMN availability_status varchar(20)")
        )
        monkeypatch.setattr(revision, "op", TestOps(c))
        try:
            yield c
        finally:
            trans.rollback()


def test_a_drifted_database_gets_the_shape_of_the_migrations(conn):
    built = _shape(conn)
    for statement in DRIFT:
        conn.execute(text(statement))
    # 4 indexes missing or broken, 3 extra, 9 defaults, 1 type.
    assert len(_shape(conn) - built) == 1 + 3 + 9 + 1
    revision.upgrade()
    assert _shape(conn) == built


def test_not_null_left_without_its_default_is_repaired(conn):
    # Each step is committed by itself, so a run cut short can leave this shape.
    # No code writes the column: with NOT NULL and no default no row gets in.
    built = _shape(conn)
    conn.execute(
        text("ALTER TABLE producers ALTER COLUMN availability_status SET NOT NULL")
    )
    revision.upgrade()
    assert _shape(conn) == built


def test_a_run_cut_short_never_refuses_a_row_and_the_next_one_finishes(
    conn, monkeypatch
):
    built = _shape(conn)
    for statement in DRIFT:
        conn.execute(text(statement))
    real = revision.op.alter_column

    def cut_after_the_first(*args, **kwargs):
        real(*args, **kwargs)
        raise InterruptedError

    monkeypatch.setattr(revision.op, "alter_column", cut_after_the_first, raising=False)
    with pytest.raises(InterruptedError):
        revision.upgrade()
    default, nullable = conn.execute(
        text(
            "SELECT column_default, is_nullable FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = 'producers' "
            "AND column_name = 'availability_status'"
        )
    ).one()
    assert default is not None or nullable == "YES"
    monkeypatch.setattr(revision.op, "alter_column", real, raising=False)
    revision.upgrade()
    assert _shape(conn) == built


def test_a_database_with_that_shape_is_left_alone(conn):
    built = _shape(conn)
    revision.upgrade()
    revision.upgrade()
    assert _shape(conn) == built


def test_indexes_wait_for_open_transactions_and_alters_do_not(conn, monkeypatch):
    for statement in DRIFT:
        conn.execute(text(statement))
    waits: dict[str, set[str]] = {}
    for step in ("create_index", "drop_index", "alter_column"):
        real = getattr(revision.op, step)

        def record(*args, _step=step, _real=real, **kwargs):
            now = conn.execute(text("SHOW lock_timeout")).scalar_one()
            waits.setdefault(_step, set()).add(now)
            return _real(*args, **kwargs)

        monkeypatch.setattr(revision.op, step, record, raising=False)
    revision.upgrade()
    assert waits["create_index"] == waits["drop_index"] == {"0"}
    assert waits["alter_column"] == {"5s"}
