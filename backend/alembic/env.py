import os
import sys
import time

# Ensure `backend/` is on sys.path so `from app.xxx import ...` resolves
# when alembic is invoked from any working directory.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from logging.config import fileConfig

from sqlalchemy import engine_from_config, pool, text

from alembic import context

# ── ORM setup ────────────────────────────────────────────────────────────────
# Import Base first, then the models module.  Importing the module (not just
# the __init__ re-exports) guarantees that every class defined in models.py —
# including City, GroupBuy, GroupBuyCommit, CategoryRequest —
# is registered with Base.metadata before autogenerate runs.
from app.database import Base
import app.models.models  # noqa: F401

# ── alembic config ────────────────────────────────────────────────────────────
config = context.config

# Override sqlalchemy.url from pydantic-settings (reads DATABASE_URL_PRODUCTION
# or DATABASE_URL_STAGING with DATABASE_URL fallback — see backend/app/config.py).
# This means alembic.ini never contains a hardcoded connection string, and the
# same file works identically for local dev, staging, and prod.
# MEH-3307: MIGRATION_DATABASE_URL (the schema owner) wins when it is set, so
# the app itself can run as a role without DDL rights. app/database.py.
from app.database import migration_database_url  # noqa: E402

# `%` doubled: Config is a ConfigParser, and a percent-encoded password in the
# URL would otherwise be read as an interpolation and fail the boot.
config.set_main_option("sqlalchemy.url", migration_database_url().replace("%", "%%"))

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

# MEH-4443 C4: handed to Alembic as a one-item LIST on purpose. Alembic gives
# the MetaData that `op.create_table` & co. build the naming convention of
# `target_metadata` only when it is a single MetaData (`hasattr(mt,
# "naming_convention")` in alembic/operations/schemaobj.py). The revisions
# written before the convention existed must keep producing the names Postgres
# chose, which production has and which later revisions drop by name; with the
# convention they produced other names and `upgrade` broke at a4c7d2f9e1b8.
# `alembic check` and autogenerate accept a list and still see every model and
# the names the convention gave them (autogenerate writes them as `op.f(...)`).
target_metadata = [Base.metadata]

# MEH-273: fixed 64-bit key for the migration advisory lock (run_migrations_online).
# Any stable arbitrary bigint works — it just namespaces the lock to alembic runs
# so an unrelated pg_advisory lock elsewhere can't collide. Must be identical
# across all runners for the mutual exclusion to hold.
MIGRATION_ADVISORY_LOCK_KEY = 273273273
# MEH-4443: how often a waiting runner asks for the lock again.
MIGRATION_LOCK_POLL_SECONDS = 1.0

# MEH-4275: the longest a migration statement waits for a lock before it gives
# up. Without it, an ALTER queued behind a long query holds every later read
# and write on that table until the query ends. 5 s fails the boot instead
# (Railway keeps the old deployment serving); a retry usually lands. It is the
# connection's startup value, so a revision's `SET LOCAL lock_timeout TO
# DEFAULT` returns to 5 s, not to "wait forever". It holds for every
# statement, row locks of a backfill included. A revision that must wait
# longer sets its own (`SET LOCAL lock_timeout = '30s'` in the transaction; in
# an autocommit_block, `SET lock_timeout = 0` … `RESET lock_timeout`, the
# CREATE INDEX CONCURRENTLY recipe in docs/MIGRATIONS.md).
# The migration URL must be a direct connection with no `options` of its own:
# connect_args["options"] replaces any in the URL.
MIGRATION_LOCK_TIMEOUT = "5s"


def run_migrations_offline() -> None:
    """Emit migration SQL without an active connection (--sql flag)."""
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
    )
    with context.begin_transaction():
        # MEH-4275: this line is for the linter (squawk,
        # scripts/ci/squawk-new-revisions.sh). It is not the online setup: a
        # revision's `SET LOCAL lock_timeout TO DEFAULT` would drop it to 0 for
        # the rest of an emitted script, which is never meant to be run.
        context.execute(f"SET lock_timeout = '{MIGRATION_LOCK_TIMEOUT}'")
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations against a live DB connection."""
    connectable = engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
        connect_args={
            # MEH-4443 C3: now() in a data migration stores UTC, as in the app.
            "options": f"-c lock_timeout={MIGRATION_LOCK_TIMEOUT} -c timezone=UTC"
        },
    )
    with connectable.connect() as connection:
        # MEH-273: serialize concurrent `alembic upgrade` runs. Two runners
        # (e.g. overlapping Railway deploys, both booting the Dockerfile
        # migrate step) would otherwise race on `upgrade head` — the loser can
        # observe a half-applied head and partially re-apply a revision. The
        # second runner BLOCKS here until the first is done, then re-reads the
        # now-current head and no-ops. Single-runner acquires it uncontended.
        # MEH-4275: a SESSION lock, not a transaction one, so it also covers a
        # revision that leaves the transaction for an `autocommit_block` (the
        # CREATE INDEX CONCURRENTLY recipe in docs/MIGRATIONS.md); released by
        # the unlock below or, on a crash, when the connection closes. Waiting
        # for the other runner is meant to block, without a time limit.
        # MEH-4443: the wait polls pg_try_advisory_lock and ends its
        # transaction between tries. A blocking pg_advisory_lock held a
        # snapshot while it waited, and the other runner's CREATE INDEX
        # CONCURRENTLY waits for every older snapshot: Postgres reported a
        # deadlock and killed the first runner (reproduced 14/12/2026).
        # Offline mode (--sql) is untouched: there is no session to lock.
        while not connection.execute(
            text("SELECT pg_try_advisory_lock(:lock_key)"),
            {"lock_key": MIGRATION_ADVISORY_LOCK_KEY},
        ).scalar():
            connection.commit()
            time.sleep(MIGRATION_LOCK_POLL_SECONDS)
        connection.commit()
        try:
            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                compare_type=True,
            )
            with context.begin_transaction():
                context.run_migrations()
        finally:
            connection.rollback()
            connection.execute(
                text("SELECT pg_advisory_unlock(:lock_key)"),
                {"lock_key": MIGRATION_ADVISORY_LOCK_KEY},
            )
            connection.commit()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
