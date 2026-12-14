"""MEH-4443 C4: every primary key, foreign key and unique constraint follows the
naming rule (`NAMING_CONVENTION` in app/database.py), and revision 5c1e9a7d3b20
gets a migrated database there.

One scratch database is migrated through the whole history to head, one is
built with `create_all` from the models; their constraint names must be the
same. That holds the rule for every later revision too: env.py hands Alembic
the metadata as a list, so `op.create_table` or `op.create_foreign_key`
without a name gets the name Postgres picks, and `alembic check` compares
unique names only. Such a revision fails here.

A second case: a database with a duplicate foreign key (one lookup finds two)
must stop the revision before the first rename, with every name unchanged.

The migrated one also has one foreign key renamed before the revision runs (a
`_fkey1` like an old re-create leaves), which the revision must still find by
what it is. Downgrade must give back the names Postgres had chosen.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

from app.database import Base
import app.models  # noqa: F401  (registers every table)

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
REV = "5c1e9a7d3b20"
PARENT = "9494f32ec563"

pytestmark = pytest.mark.serial

_NAMES = text(
    """
    SELECT t.relname || '.' || c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public' AND c.contype IN ('p', 'f', 'u')
      AND t.relname <> 'alembic_version'
    """
)


def _alembic(url: str, *args: str) -> None:
    env = {**os.environ, "DATABASE_URL": url}
    done = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=900,
    )
    assert done.returncode == 0, done.stdout[-2000:] + done.stderr[-2000:]


def _names(engine) -> set[str]:
    with engine.connect() as conn:
        return set(conn.execute(_NAMES).scalars())


def test_migrated_names_equal_the_models_names_and_downgrade_restores_them():
    base = make_url(os.environ["DATABASE_URL"])
    tag = uuid.uuid4().hex[:8]
    migrated, built = f"{base.database}_c4m_{tag}", f"{base.database}_c4b_{tag}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{migrated}"'))
        conn.execute(text(f'CREATE DATABASE "{built}"'))
    url = base.set(database=migrated).render_as_string(hide_password=False)
    m_engine = create_engine(url)
    b_engine = create_engine(base.set(database=built))
    try:
        Base.metadata.create_all(b_engine)
        want = _names(b_engine)
        assert "producers.uq_producers_slug" in want  # control: the rule is on

        _alembic(url, "upgrade", PARENT)
        before = _names(m_engine)
        assert "producers.producers_slug_key" in before  # control: old names
        with m_engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE reports RENAME CONSTRAINT reports_reporter_id_fkey"
                    " TO reports_reporter_id_fkey1"
                )
            )

        _alembic(url, "upgrade", "head")
        assert _names(m_engine) == want

        _alembic(url, "downgrade", PARENT)
        after = _names(m_engine)
        drifted = "reports.reports_reporter_id_fkey1"
        assert after == (before - {drifted}) | {"reports.reports_reporter_id_fkey"}
    finally:
        m_engine.dispose()
        b_engine.dispose()
        with admin.connect() as conn:
            for name in (migrated, built):
                conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


def _alembic_fails(url: str, *args: str) -> str:
    env = {**os.environ, "DATABASE_URL": url}
    done = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=900,
    )
    assert done.returncode != 0, (
        "the revision ran on a database it cannot rename safely"
    )
    return done.stdout + done.stderr


def test_a_drifted_database_stops_before_the_first_rename():
    base = make_url(os.environ["DATABASE_URL"])
    name = f"{base.database}_c4d_{uuid.uuid4().hex[:8]}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = base.set(database=name).render_as_string(hide_password=False)
    engine = create_engine(url)
    try:
        _alembic(url, "upgrade", PARENT)
        with engine.begin() as conn:
            conn.execute(
                text(
                    "ALTER TABLE users ADD CONSTRAINT users_producer_id_fkey1"
                    " FOREIGN KEY (producer_id) REFERENCES producers (id)"
                )
            )
        before = _names(engine)
        out = _alembic_fails(url, "upgrade", REV)
        assert "stopped before any change" in out
        assert "users_producer_id_fkey1" in out
        assert _names(engine) == before

        with engine.begin() as conn:
            conn.execute(
                text("ALTER TABLE users DROP CONSTRAINT users_producer_id_fkey1")
            )
        _alembic(url, "upgrade", REV)
        assert "producers.uq_producers_slug" in _names(engine)
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()
