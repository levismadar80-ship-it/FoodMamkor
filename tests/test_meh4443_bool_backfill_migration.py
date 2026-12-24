"""MEH-4443 C2: revision 9494f32ec563 (server defaults + NULL backfill).

1. Every column in its FLAGS list is NOT NULL in the models (the Contract
   revision 344c57283756 landed), and each server default equals the model's
   Python default.
2. On a scratch database: rows holding NULL before the revision read as the
   revision says after it (users.is_blocked NULL → false, a true stays true),
   and a row inserted without the column gets the server default.
"""

from __future__ import annotations

import importlib.util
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
REV = "9494f32ec563"
PARENT = "d7528873d405"

pytestmark = pytest.mark.serial


def _flags() -> tuple[tuple[str, str, str, str], ...]:
    path = next((BACKEND / "alembic" / "versions").glob(f"{REV}_*.py"))
    spec = importlib.util.spec_from_file_location("rev_9494", path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module.FLAGS


def test_flags_are_not_null_in_the_models_and_defaults_match():
    # The Contract revision (344c57283756) made every flag NOT NULL, so no
    # `bool_null` row is left in the exempt list and each model says so.
    exempt = [
        line
        for line in (ROOT / "tests" / "table_rules_exempt.txt").read_text().splitlines()
        if line.startswith("bool_null\t")
    ]
    assert exempt == []
    flags = _flags()
    assert len(flags) == 26  # control: the list was read
    tables = Base.metadata.tables
    for table, column, default, null_means in flags:
        col = tables[table].c[column]
        assert col.nullable is False, (table, column)
        if (table, column) == ("producers", "is_available_today"):
            # MEH-2273: in the table only; a Python default would put it back in every INSERT.
            assert col.default is None
        else:
            assert str(col.default.arg).lower() == default, (table, column)
        assert str(col.server_default.arg).lower() == default, (table, column)
        assert null_means in ("true", "false")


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


def test_nulls_read_as_today_after_the_revision():
    base = make_url(os.environ["DATABASE_URL"])
    name = f"{base.database}_c2_{uuid.uuid4().hex[:8]}"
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
                    "INSERT INTO users (id, email, name, is_blocked, is_producer, email_verified)"
                    " VALUES (gen_random_uuid(), 'was-null@c2.test', 'a', NULL, NULL, true)"
                )
            )
        _alembic(url, "upgrade", REV)
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (id, email, name) VALUES (gen_random_uuid(), 'new@c2.test', 'b')"
                )
            )
            rows = dict(
                conn.execute(
                    text(
                        "SELECT email, (is_blocked, is_producer, email_verified)::text FROM users"
                        " WHERE email LIKE '%@c2.test'"
                    )
                ).all()
            )
        assert rows == {"was-null@c2.test": "(f,f,t)", "new@c2.test": "(f,f,f)"}
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()
