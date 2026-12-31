from typing import Any
import logging
import os
from collections.abc import Iterator

import anyio
import anyio.to_thread

from fastapi import BackgroundTasks
from sqlalchemy import Connection, MetaData, create_engine, event
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker
from sqlalchemy.pool import QueuePool

from app.config import settings

log = logging.getLogger(__name__)


def _int_env(name: str, default: int, *, minimum: int = 0) -> int:
    """MEH-770 (SEN-001): parse a positive-integer pool tuning knob from the
    environment with a safe fallback. Empty / unset / non-int / below-minimum
    values fall back to ``default`` (logged once) so a fat-fingered Railway
    var can never crash boot or silently disable the pool guard.
    """
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    try:
        value = int(raw)
    except ValueError:
        log.warning("invalid %s=%r (not an int) — using default %s", name, raw, default)
        return default
    if value < minimum:
        log.warning(
            "invalid %s=%s (< %s) — using default %s", name, value, minimum, default
        )
        return default
    return value


# MEH-770 (SEN-001): explicit, env-overridable engine pool sizing. Read here
# (not in config.py BaseSettings) because config.py is permission-protected /
# out of this ticket's file scope; same env-var contract. Defaults keep the
# prod-proven ceiling of 15 connections per worker — the implicit SQLAlchemy
# 5+10 default that SEN-001's burst exhausted — while moving more into the
# persistent pool. New env vars (listed in the PR body for Sapir's Railway
# step): DB_POOL_SIZE / DB_MAX_OVERFLOW / DB_POOL_TIMEOUT / DB_POOL_RECYCLE.
DB_POOL_SIZE = _int_env("DB_POOL_SIZE", 10, minimum=1)
DB_MAX_OVERFLOW = _int_env("DB_MAX_OVERFLOW", 5, minimum=0)
DB_POOL_TIMEOUT = _int_env("DB_POOL_TIMEOUT", 30, minimum=1)
DB_POOL_RECYCLE = _int_env("DB_POOL_RECYCLE", 1800, minimum=1)


class _ObservableQueuePool(QueuePool):
    """MEH-770 (SEN-001): QueuePool that emits ONE structured log line when a
    connection checkout times out because the pool is exhausted.

    SQLAlchemy raises ``sqlalchemy.exc.TimeoutError`` from the (stable, 2.0.x)
    ``_do_get`` checkout hook with the message
    ``QueuePool limit of size N overflow M reached``. Without this, the ~500-
    event production burst scattered across every endpoint that happened to be
    waiting on the pool. Logging a single ``db_pool_exhausted`` line at the
    source lets Sentry group the whole burst under one issue. Behaviour is
    unchanged — we log and re-raise the identical exception.
    """

    def _do_get(self) -> Any:
        try:
            return super()._do_get()
        except PoolTimeoutError:
            log.error(
                "db_pool_exhausted pool_size=%s max_overflow=%s timeout=%s "
                "checkedout=%s overflow=%s",
                DB_POOL_SIZE,
                DB_MAX_OVERFLOW,
                DB_POOL_TIMEOUT,
                self.checkedout(),
                self.overflow(),
            )
            raise


# MEH-4223: the longest a single SQL statement may run on the app's engine.
# The slowest request path measured was GET /producers at ~2 s at peak
# (before MEH-3625); 15 s is the value GitLab runs its web nodes with. A code
# constant, not an env var: changing it is a reviewed decision. A job that
# genuinely needs longer runs `SET LOCAL statement_timeout = 0` in its own
# transaction (backend/scripts/reset_staging.py `wipe`).
STATEMENT_TIMEOUT_MS = 15_000

# MEH-4443: the longest a connection may sit inside an open transaction doing
# nothing. Postgres's default is never, so a session that was never committed
# or closed (a leaked Session, a hung job) kept its row locks and its pool
# slot, and held back VACUUM, until the process died. GitLab documents 60 s,
# but its code never waits on an outside call inside a transaction; ours
# does (an authenticated request holds one from the auth lookup through an
# AI or Cloudinary call). Every such call is now bounded: AI 60 s per httpx
# phase x 3 tries (config.AI_HTTP_TIMEOUT_S), Cloudinary 60 s
# (cloudinary_utils), web push 10 s, the menu reader 60 s. 10 minutes sits well above the worst bounded
# wait and still ends a stuck one the same hour. Postgres docs: 1 hour at
# most, 1 minute if the query load is well known.
IDLE_IN_TRANSACTION_TIMEOUT_MS = 600_000


def _engine_kwargs_for(database_url: str) -> dict[str, Any]:
    """MEH-770 (SEN-001): assemble ``create_engine`` kwargs.

    Pool sizing + the observable pool apply only to the psycopg2/Postgres path
    — SQLite (tests/local) uses its own pool implementation and rejects
    ``pool_size``/``max_overflow``. ``pool_pre_ping`` is safe on both and
    transparently drops dead connections on checkout. ``connect_timeout=10``
    means a broken DB host raises ``OperationalError`` in 10s (so lifespan can
    catch it and the app still comes up) instead of hanging on the OS TCP
    timeout. ``pool_recycle`` proactively retires connections Railway may have
    idled out. All pool values come from env with conservative defaults — see
    the capacity math in the PR body.
    """
    kwargs: dict[str, Any] = {"pool_pre_ping": True}
    if database_url.startswith(("postgresql", "postgres")):
        kwargs.update(
            connect_args={
                "connect_timeout": 10,
                # MEH-4223: every statement on the app's connections is cut
                # off at STATEMENT_TIMEOUT_MS, so one stuck query cannot hold
                # a pool slot forever. Migrations build their own engine from
                # migration_database_url() and are not affected.
                # MEH-4443 C3: the session clock is UTC on every connection,
                # not whatever the server default is. Python now binds aware
                # UTC values; where one meets a naive `timestamp` column,
                # Postgres reads the column in the session zone, so this is
                # what makes that comparison exact.
                "options": (
                    f"-c statement_timeout={STATEMENT_TIMEOUT_MS} -c timezone=UTC"
                    " -c idle_in_transaction_session_timeout="
                    f"{IDLE_IN_TRANSACTION_TIMEOUT_MS}"
                ),
            },
            poolclass=_ObservableQueuePool,
            pool_size=DB_POOL_SIZE,
            max_overflow=DB_MAX_OVERFLOW,
            pool_timeout=DB_POOL_TIMEOUT,
            pool_recycle=DB_POOL_RECYCLE,
        )
    return kwargs


# hide_parameters (MEH-4467): a database error's text goes to Sentry and the
# logs, and SQLAlchemy would print the values in it: search words, an email.
engine = create_engine(
    settings.database_url,
    hide_parameters=True,
    **_engine_kwargs_for(settings.database_url),
)


# MEH-3307: the app and the migrations may connect as two different database
# roles. The app's role (DATABASE_URL / DATABASE_URL_<ENV>) can read and write
# rows but not change the schema; MIGRATION_DATABASE_URL is the schema owner,
# used only by alembic/env.py and scripts/migrate_on_boot.py at boot. Unset →
# the migrations use the app's URL, exactly as before. Read here and not in
# config.py for the reason the pool knobs above are (config.py is
# permission-protected); runbook: docs/DEPLOYMENT.md «Two database roles».
# DO NOT use this URL for request handling — only the migration step.
def migration_database_url() -> str:
    """The URL Alembic connects with: MIGRATION_DATABASE_URL, else the app's."""
    return (os.getenv("MIGRATION_DATABASE_URL") or "").strip() or settings.database_url


SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


# MEH-4443 step C4: one naming rule for every primary key, foreign key and
# unique constraint. Revision 5c1e9a7d3b20 renamed the existing ones to match.
# "ix" is SQLAlchemy's own default, written out so the whole rule is in one
# place. CHECK constraints are all named by hand and keep their names.
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_N_name)s",
    "fk": "fk_%(table_name)s_%(column_0_N_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


# MEH-1665: the *_name_trgm indexes use gin_trgm_ops, which needs pg_trgm.
# Deployed databases get it from Alembic (revision b7d3e9a1c5f2); this covers
# create_all (tests, local dev) so the schema builds the same way there.
@event.listens_for(Base.metadata, "before_create")
def _create_pg_trgm(_target: Any, connection: Connection, **_kw: Any) -> None:
    if connection.dialect.name == "postgresql":
        connection.exec_driver_sql("CREATE EXTENSION IF NOT EXISTS pg_trgm")


def rollback_or_log(db: Session, where: str) -> None:
    """Roll back inside an `except` that must not raise again.

    A rollback itself fails when the connection died. That is a line in the
    log, never silence: the session is unusable from here, and the next error
    on it would otherwise point at the wrong place."""
    try:
        db.rollback()
    except Exception:  # noqa: BLE001 — the caller promised not to raise
        log.warning("rollback failed [%s]", where, exc_info=True)


def end_transaction(db: Session) -> None:
    """MEH-2889: return a session's connection to the pool, keep its instances.

    For a background task that was handed the request's session: by then
    `_release_session` has closed it once, so the only open transaction is the
    task's own, and its writes are already committed. `commit()` ends that
    transaction (a no-op when none is open); `rollback()` is the fallback for
    a session left in a failed state. Never raises: it runs in a `finally`.
    """
    try:
        db.commit()
    except Exception:  # noqa: BLE001 — a failed session must still let go
        rollback_or_log(db, "end_transaction")


async def _release_session(db: Session) -> None:
    """MEH-2886: give the request's connection back to the pool.

    Queued by ``get_db`` as the request's FIRST background task.

    Async on purpose, with ``db.close`` on a PRIVATE one-token limiter — the
    same thing FastAPI does for a yield dependency's exit
    (fastapi/concurrency.py:21-27). A plain sync task would go through
    Starlette's run_in_threadpool, i.e. the default 40-token limiter that the
    (sync) endpoints also use: under load every token can be held by a handler
    blocked on pool checkout, and the release that would free them waits for a
    token → nothing moves until pool_timeout (MEH-2886 chunk-2 review,
    measured; tests/test_meh2886_db_release.py pins it).

    Never raises: Starlette runs a request's tasks in one loop, so an exception
    here would cancel every task queued after it (the request's emails).
    """
    try:
        await anyio.to_thread.run_sync(db.close, limiter=anyio.CapacityLimiter(1))
    except Exception:  # noqa: BLE001 — must not take the request's tasks down
        log.exception("db_release_before_tasks_failed")


def get_db(background_tasks: BackgroundTasks) -> Iterator[Session]:
    """One session per request.

    MEH-2886: ``db.close()`` used to run only in ``finally`` — which, for a
    request-scoped yield dependency, is AFTER Starlette has run every
    BackgroundTask (fastapi/routing.py:148-155; starlette/responses.py:169-170).
    A route that touched the DB and then queued an email held a pool connection
    for as long as Resend took; 15 slow sends emptied the 10+5 pool.

    Now the close is queued as the first background task. Dependencies are
    solved before the endpoint runs, so it is ahead of every ``add_task`` the
    endpoint makes, and it runs after the response is built (serialization of
    ORM objects is finished). A task that is handed this ``db`` (fire_alerts,
    notify_cities — docs/audits/2026-11-db-release-phase0.md §2.4) still works:
    the session re-opens a connection on use, and the ``finally`` below
    releases it after the last task.

    DO NOT return a ``Response(background=...)`` from a route that depends on
    this: FastAPI then drops every solved task, this close included
    (fastapi/routing.py:751-752). tests/test_meh2886_db_release.py guards it.
    DO NOT call ``next(get_db())`` outside a request — use ``SessionLocal()``.
    """
    db = SessionLocal()
    background_tasks.add_task(_release_session, db)
    try:
        yield db
    finally:
        db.close()
