"""MEH-4443 C3: revision 7c3e9a1d5b20 (instant columns become timestamptz).

1. Every column of its frozen COLUMNS list is a UtcDateTime column in the
   models, and each of those is timezone-aware now. That the list missed none
   is read from the database in 2: a table created by a later revision is
   born `timestamptz` and is not in the list.
2. On a scratch database: the ALTER rewrites no table (users keeps its
   relfilenode), the column turns `timestamptz`, a stored value keeps its
   instant, and downgrade turns it back the same way.
3. `market_wall_clock` gives the Israel day of 22:30 UTC on 30/6 as 1/7,
   whichever way the model declares the column and whichever type the
   database holds (the deploy window, and a rollback of either side). The double `timezone()` that the
   naive columns needed gives 30/6 on an aware column.
"""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
import uuid
from datetime import date
from pathlib import Path

import pytest
from sqlalchemy import (
    Column,
    MetaData,
    String,
    Table,
    create_engine,
    func,
    select,
    text,
)
from sqlalchemy.engine import make_url

from app.database import Base
import app.models  # noqa: F401  (registers every table)
from app.models.utc_datetime import UtcDateTime, market_wall_clock

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
REV = "7c3e9a1d5b20"
PARENT = "344c57283756"
ZONE = "Asia/Jerusalem"

pytestmark = pytest.mark.serial


def _columns() -> dict[str, tuple[str, ...]]:
    path = next((BACKEND / "alembic" / "versions").glob(f"{REV}_*.py"))
    spec = importlib.util.spec_from_file_location("rev_c3", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.COLUMNS


def _model_utc_columns() -> set[tuple[str, str]]:
    return {
        (t.name, c.name)
        for t in Base.metadata.tables.values()
        for c in t.columns
        if isinstance(c.type, UtcDateTime)
    }


def test_frozen_list_is_the_models_utc_columns():
    frozen = {(t, c) for t, cols in _columns().items() for c in cols}
    models = _model_utc_columns()
    assert len(frozen) == 184  # control: the list was read
    assert frozen <= models, sorted(frozen - models)
    for table, column in models:
        assert Base.metadata.tables[table].c[column].type.timezone is True, (
            table,
            column,
        )


def _alembic(url: str, *args: str) -> None:
    env = {**os.environ, "DATABASE_URL": url}
    done = subprocess.run(
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=600,
    )
    assert done.returncode == 0, done.stdout[-2000:] + done.stderr[-2000:]


def _users(aware: bool) -> Table:
    return Table(
        "users",
        MetaData(),
        Column("email", String),
        Column("created_at", UtcDateTime(timezone=aware)),
    )


def _israel_day(conn, aware: bool) -> date:
    users = _users(aware)
    return conn.execute(
        select(func.date(market_wall_clock(users.c.created_at, ZONE))).where(
            users.c.email == "c3@c3.test"
        )
    ).scalar_one()


def test_no_rewrite_same_instant_and_the_israel_day():
    base = make_url(os.environ["DATABASE_URL"])
    name = f"{base.database}_c3_{uuid.uuid4().hex[:8]}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = base.set(database=name).render_as_string(hide_password=False)
    engine = create_engine(url, connect_args={"options": "-c timezone=UTC"})
    node_sql = text("SELECT relfilenode FROM pg_class WHERE relname = 'users'")
    type_sql = text(
        "SELECT data_type FROM information_schema.columns "
        "WHERE table_name = 'users' AND column_name = 'created_at'"
    )
    naive_sql = text(
        "SELECT table_name, column_name FROM information_schema.columns "
        "WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'"
    )
    value_sql = text("SELECT created_at::text FROM users WHERE email = 'c3@c3.test'")
    try:
        _alembic(url, "upgrade", PARENT)
        with engine.begin() as conn:
            naive = {tuple(row) for row in conn.execute(naive_sql)}
            assert ("users", "created_at") in naive  # control: the query finds them
            conn.execute(
                text(
                    "INSERT INTO users (id, email, name, created_at) VALUES "
                    "(gen_random_uuid(), 'c3@c3.test', 'a', '2026-06-30 22:30:00')"
                )
            )
            node_before = conn.execute(node_sql).scalar_one()
            assert conn.execute(type_sql).scalar_one() == "timestamp without time zone"
            # Both declarations give the Israel day, so the code and the
            # migration can ship in either order (and roll back alone).
            assert _israel_day(conn, aware=False) == date(2026, 7, 1)
            assert _israel_day(conn, aware=True) == date(2026, 7, 1)

        _alembic(url, "upgrade", REV)
        with engine.begin() as conn:
            assert conn.execute(node_sql).scalar_one() == node_before, (
                "table was rewritten"
            )
            assert conn.execute(type_sql).scalar_one() == "timestamp with time zone"
            naive = {tuple(row) for row in conn.execute(naive_sql)}
            missed = naive & _model_utc_columns()
            assert not missed, f"left naive by the revision: {sorted(missed)}"
            assert conn.execute(value_sql).scalar_one() == "2026-06-30 22:30:00+00"
            assert _israel_day(conn, aware=True) == date(2026, 7, 1)
            assert _israel_day(conn, aware=False) == date(2026, 7, 1)
            users = _users(True)
            old_way = func.date(
                func.timezone(ZONE, func.timezone("UTC", users.c.created_at))
            )
            wrong = conn.execute(
                select(old_way).where(users.c.email == "c3@c3.test")
            ).scalar_one()
            assert wrong == date(2026, 6, 30)  # control: why the helper exists

        _alembic(url, "downgrade", PARENT)
        with engine.begin() as conn:
            assert conn.execute(node_sql).scalar_one() == node_before
            assert conn.execute(type_sql).scalar_one() == "timestamp without time zone"
            assert conn.execute(value_sql).scalar_one() == "2026-06-30 22:30:00"
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()
