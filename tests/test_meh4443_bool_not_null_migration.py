"""MEH-4443 C2 Contract: revision 344c57283756 (SET NOT NULL on the 26 flags).

On a scratch database at the Expand revision (9494f32ec563):
1. a NULL written after the Expand (an older app version during the deploy)
   reads as the Expand revision says once the Contract runs;
2. after the Contract a NULL insert is refused by Postgres;
3. downgrade lets a NULL in again.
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
from sqlalchemy.exc import IntegrityError

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
REV = "344c57283756"
EXPAND = "9494f32ec563"

pytestmark = pytest.mark.serial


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


def _insert_null_user(conn, email: str) -> None:
    conn.execute(
        text(
            "INSERT INTO users (id, email, name, is_blocked) "
            "VALUES (gen_random_uuid(), :e, 'a', NULL)"
        ),
        {"e": email},
    )


def test_contract_maps_late_nulls_then_refuses_new_ones():
    base = make_url(os.environ["DATABASE_URL"])
    name = f"{base.database}_c2b_{uuid.uuid4().hex[:8]}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = base.set(database=name).render_as_string(hide_password=False)
    engine = create_engine(url)
    try:
        _alembic(url, "upgrade", EXPAND)
        with engine.begin() as conn:
            _insert_null_user(conn, "late-null@c2b.test")  # an old app, mid-deploy
        _alembic(url, "upgrade", REV)
        with engine.begin() as conn:
            got = conn.execute(
                text("SELECT is_blocked FROM users WHERE email = 'late-null@c2b.test'")
            ).scalar_one()
        assert got is False
        with pytest.raises(IntegrityError, match="not-null|null value"):
            with engine.begin() as conn:
                _insert_null_user(conn, "refused@c2b.test")
        _alembic(url, "downgrade", EXPAND)
        with engine.begin() as conn:
            _insert_null_user(conn, "after-downgrade@c2b.test")
    finally:
        engine.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()
