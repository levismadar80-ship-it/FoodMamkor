"""MEH-4275: a migration waits at most 5 s for a table lock, never forever.

Without a limit, an ALTER queued behind a long query holds every later read
and write on that table until the query ends. backend/alembic/env.py makes
5 s the migration connection's startup value, and lifts it only around the
advisory lock that serialises two runners (MEH-273), which must still block.

One scratch database, real alembic CLI; the tests run in file order:
  1. at the parent of 2bfca0f512a7 (a revision that ends with
     `SET LOCAL lock_timeout TO DEFAULT`), another session holds SHARE on
     alembic_version, so the final version bump waits → the upgrade fails with
     a lock timeout. Proves 5 s is the startup value, not a SET that TO DEFAULT
     would undo, and that nothing waits forever.
  2. another session holds the advisory lock → the upgrade waits for it
     (still running after 3 s), then succeeds once it is released.
  3. the CREATE INDEX CONCURRENTLY recipe of docs/MIGRATIONS.md succeeds behind
     an open writing transaction, and leaves a valid index.
  4. `--sql` output carries the SET, for the squawk lint.
  5. MEH-4443: two runners at once while the first builds an index
     CONCURRENTLY. The waiting runner must hold no snapshot, or the build
     waits for it while it waits for the build, and Postgres kills one as a
     deadlock (reproduced 14/12/2026 with the old blocking pg_advisory_lock).
"""

from __future__ import annotations

import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from collections.abc import Iterator
from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parents[1] / "backend"
BASELINE = "ef8fb1858f5b"
TO_DEFAULT_REV = (
    "2bfca0f512a7"  # its upgrade ends with SET LOCAL lock_timeout TO DEFAULT
)
TO_DEFAULT_PARENT = "e8a4c2f6b1d9"
ADVISORY_KEY = 273273273  # env.py MIGRATION_ADVISORY_LOCK_KEY
RECIPE_REV = "meh4275cic01"
SECOND_REV = "meh4443cic02"

pytestmark = pytest.mark.serial


def _alembic(
    url: str, *args: str, ini: Path = BACKEND / "alembic.ini"
) -> subprocess.Popen[str]:
    env = {**os.environ, "DATABASE_URL": url, "ENV": "test"}
    for key in (
        "DATABASE_URL_STAGING",
        "DATABASE_URL_PRODUCTION",
        "MIGRATION_DATABASE_URL",
    ):
        env.pop(key, None)
    return subprocess.Popen(
        [sys.executable, "-m", "alembic", "-c", str(ini), *args],
        cwd=BACKEND,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )


def _finish(proc: subprocess.Popen[str]) -> tuple[int, str]:
    out, _ = proc.communicate(timeout=300)
    return proc.returncode, out


class _Holder:
    """Runs `sql` in an open transaction until release() (or 120 s)."""

    def __init__(self, url: str, sql: str) -> None:
        self._engine = create_engine(url)
        self._ready, self._release = threading.Event(), threading.Event()
        self._thread = threading.Thread(target=self._run, args=(sql,))
        self._thread.start()
        assert self._ready.wait(30), "the holder never got its lock"

    def _run(self, sql: str) -> None:
        with self._engine.connect() as conn, conn.begin():
            conn.execute(text(sql))
            self._ready.set()
            self._release.wait(120)

    def release(self) -> None:
        self._release.set()
        self._thread.join()
        self._engine.dispose()


def _wait_until_blocked(url: str, proc: subprocess.Popen[str]) -> None:
    """Until some other session of this database waits on a lock (the
    migration), or the migration exits first (then the test reads why).
    Autocommit: inside one transaction pg_stat_activity is a frozen snapshot."""
    engine = create_engine(url, isolation_level="AUTOCOMMIT")
    try:
        with engine.connect() as conn:
            for _ in range(600):
                waiting = conn.execute(
                    text(
                        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database()"
                        " AND pid <> pg_backend_pid() AND wait_event_type = 'Lock'"
                    )
                ).scalar_one()
                if waiting or proc.poll() is not None:
                    return
                time.sleep(0.1)
            rows = conn.execute(
                text(
                    "SELECT wait_event_type, wait_event, state, left(query, 50) FROM pg_stat_activity"
                    " WHERE datname = current_database()"
                )
            ).all()
    finally:
        engine.dispose()
    pytest.fail(
        f"the migration never waited on the held lock (exit {proc.poll()}): {rows}"
    )


@pytest.fixture(scope="module")
def scratch_db() -> Iterator[str]:
    base = make_url(os.environ["DATABASE_URL"])
    name = f"{base.database}_locktimeout_{uuid.uuid4().hex[:8]}"
    admin = create_engine(base.set(database="postgres"), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        conn.execute(text(f'CREATE DATABASE "{name}"'))
    url = base.set(database=name).render_as_string(hide_password=False)
    try:
        rc, out = _finish(_alembic(url, "upgrade", TO_DEFAULT_PARENT))
        assert rc == 0, out[-2000:]
        yield url
    finally:
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
        admin.dispose()


def test_1_a_held_lock_fails_the_migration_instead_of_waiting(scratch_db):
    holder = _Holder(scratch_db, "LOCK TABLE alembic_version IN SHARE MODE")
    try:
        rc, out = _finish(_alembic(scratch_db, "upgrade", TO_DEFAULT_REV))
    finally:
        holder.release()
    assert rc != 0, "the upgrade waited out the held lock instead of giving up"
    assert "lock timeout" in out, out[-2000:]


def test_2_waiting_for_another_runner_still_blocks(scratch_db):
    holder = _Holder(scratch_db, f"SELECT pg_advisory_xact_lock({ADVISORY_KEY})")
    try:
        proc = _alembic(scratch_db, "upgrade", "heads")
        # MEH-4443: the waiter polls pg_try_advisory_lock and sleeps, so it
        # never shows as waiting on a Lock; it is simply still running.
        time.sleep(3)
        assert proc.poll() is None, "the upgrade did not wait for the other runner"
    finally:
        holder.release()
    rc, out = _finish(proc)
    assert rc == 0, out[-2000:]


def _with_recipe_revision(tmp_path: Path, url: str) -> Path:
    root = tmp_path / "image"
    shutil.copytree(
        BACKEND / "alembic",
        root / "alembic",
        ignore=shutil.ignore_patterns("__pycache__"),
    )
    ini_text = (BACKEND / "alembic.ini").read_text(encoding="utf-8")
    (root / "alembic.ini").write_text(
        ini_text.replace(
            "script_location = alembic", f"script_location = {root / 'alembic'}"
        ),
        encoding="utf-8",
    )
    rc, out = _finish(_alembic(url, "heads"))
    assert rc == 0, out
    found = re.search(r"^(\w+) \(head\)", out, re.MULTILINE)
    assert found, out
    head = found.group(1)
    recipe = (BACKEND.parent / "docs" / "MIGRATIONS.md").read_text(encoding="utf-8")
    assert 'op.execute("SET lock_timeout = 0")' in recipe  # the recipe this test runs
    (root / "alembic" / "versions" / f"29990101_0000_{RECIPE_REV}_cic.py").write_text(
        f'''"""MEH-4275 test-only: the CREATE INDEX CONCURRENTLY recipe."""
from alembic import op

revision = "{RECIPE_REV}"
down_revision = "{head}"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        op.execute("DROP INDEX CONCURRENTLY IF EXISTS ix_categories_meh4275")
        op.create_index(
            "ix_categories_meh4275", "categories", ["name"], postgresql_concurrently=True
        )
        op.execute("RESET lock_timeout")


def downgrade() -> None:
    pass
''',
        encoding="utf-8",
    )
    return root / "alembic.ini"


def test_3_concurrent_index_recipe_survives_an_open_writer(scratch_db, tmp_path):
    ini = _with_recipe_revision(tmp_path, scratch_db)
    holder = _Holder(scratch_db, "UPDATE categories SET name = name WHERE false")
    try:
        proc = _alembic(scratch_db, "upgrade", RECIPE_REV, ini=ini)
        _wait_until_blocked(scratch_db, proc)
        time.sleep(6)  # longer than the 5 s default the recipe lifts
        assert proc.poll() is None, _finish(proc)[1][-2000:]
    finally:
        holder.release()
    rc, out = _finish(proc)
    assert rc == 0, out[-2000:]
    engine = create_engine(scratch_db)
    try:
        with engine.connect() as conn:
            valid = conn.execute(
                text(
                    "SELECT indisvalid FROM pg_index WHERE indexrelid = 'ix_categories_meh4275'::regclass"
                )
            ).scalar_one()
    finally:
        engine.dispose()
    assert valid is True


def test_4_offline_sql_sets_the_lock_timeout(scratch_db):
    rc, out = _finish(_alembic(scratch_db, "upgrade", f"{BASELINE}:+1", "--sql"))
    assert rc == 0, out[-2000:]
    sql = out[out.index("BEGIN;") :]
    statements = [s.strip() for s in sql.split(";") if s.strip()]
    assert statements[:2] == ["BEGIN", "SET lock_timeout = '5s'"], statements[:3]


def test_5_two_runners_while_an_index_builds_concurrently(scratch_db, tmp_path):
    ini = _with_recipe_revision(tmp_path, scratch_db)
    (
        ini.parent / "alembic" / "versions" / f"29990102_0000_{SECOND_REV}_cic.py"
    ).write_text(
        f'''"""MEH-4443 test-only: a second CONCURRENTLY build, on top of the first."""
from alembic import op

revision = "{SECOND_REV}"
down_revision = "{RECIPE_REV}"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.get_context().autocommit_block():
        op.execute("SET lock_timeout = 0")
        op.execute("DROP INDEX CONCURRENTLY IF EXISTS ix_categories_meh4443")
        op.create_index(
            "ix_categories_meh4443", "categories", ["slug"], postgresql_concurrently=True
        )
        op.execute("RESET lock_timeout")


def downgrade() -> None:
    pass
''',
        encoding="utf-8",
    )
    # An older open transaction makes the first runner's build wait.
    holder = _Holder(scratch_db, "UPDATE categories SET name = name WHERE false")
    try:
        first = _alembic(scratch_db, "upgrade", SECOND_REV, ini=ini)
        _wait_until_blocked(scratch_db, first)
        second = _alembic(scratch_db, "upgrade", SECOND_REV, ini=ini)
        time.sleep(4)  # deadlock_timeout is 1 s: a deadlock would show by now
        assert first.poll() is None, _finish(first)[1][-2000:]
    finally:
        holder.release()
    rc1, out1 = _finish(first)
    rc2, out2 = _finish(second)
    assert rc1 == 0, out1[-2000:]
    assert rc2 == 0, out2[-2000:]
    engine = create_engine(scratch_db)
    try:
        with engine.connect() as conn:
            valid = conn.execute(
                text(
                    "SELECT indisvalid FROM pg_index WHERE indexrelid = 'ix_categories_meh4443'::regclass"
                )
            ).scalar_one()
    finally:
        engine.dispose()
    assert valid is True
