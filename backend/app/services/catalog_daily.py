# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   catalog_daily
Purpose:  Every connected Google Sheet is read once a day, so a price or stock
          the owner changed there reaches her shop with no press (Sapir
          01/01/2027).
Touches:  reads catalog_connections and Google Sheets; products, runs and the
          connection's status through services/catalog_ingest.
Does NOT: decide what may change (catalog_ingest, ADR-044 §4). Does NOT resume
          a paused connection: a much shorter list waits for its owner. Does
          NOT touch a CSV. Does NOT hold the schedule (app/startup.py).
Related:  routers/catalog_connections.py run_catalog_connection (the same read
          by a press) · tests/test_meh4821_sheet_daily.py.
History:  MEH-4821 (creation, 01/01/2027).
"""

import logging
from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models import Producer
from app.models.catalog_sync import CatalogConnection
from app.models.utc_datetime import as_utc
from app.services.catalog_ingest import (
    IngestRefused,
    ingest_snapshot,
    publish_approved_drafts,
    record_failure,
)
from app.services.catalog_sources import SourceError, read_sheet
from app.services.hebrew_calendar import is_rest_day
from app.services.job_heartbeat import (
    SHEET_DAILY_CRON,
    SHEET_DAILY_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.utils.clock import ISRAEL_TZ, utc_now

logger = logging.getLogger(__name__)

# A sheet that cannot be read is tried again every day until this many reads
# in a row failed, so a few bad days at Google heal on their own.
MAX_FAILURES = 30

# Before this day the owner's screen said that the shop changes only when she
# presses. A sheet last read earlier joins after her next press, under the text
# that says «once a day», so nobody's products change without having been told.
SAID_DAILY_SINCE = datetime(2027, 1, 1, 21, 0)


def _sheets_to_read(db: Session) -> list[UUID]:
    """Live sheets that write products, of a business whose page is live or
    paused, last read since the screen says «once a day». Oldest read first."""
    failures = func.coalesce(CatalogConnection.failure_count, 0)
    rows = (
        db.query(CatalogConnection.id)
        .join(Producer, Producer.id == CatalogConnection.producer_id)
        .filter(
            CatalogConnection.kind == "sheet",
            CatalogConnection.is_primary.is_(True),
            or_(
                CatalogConnection.status == "active",
                and_(CatalogConnection.status == "error", failures < MAX_FAILURES),
            ),
            Producer.status.in_(("approved", "inactive")),
            CatalogConnection.last_run_at >= SAID_DAILY_SINCE,
        )
        .order_by(CatalogConnection.last_run_at.asc())
    )
    return [row[0] for row in rows]


def _still_connected(db: Session, connection_id: UUID) -> CatalogConnection | None:
    conn = db.get(CatalogConnection, connection_id, populate_existing=True)
    if conn is None or conn.status not in ("active", "error"):
        return None
    return conn


def _update_one(db: Session, connection_id: UUID, now: datetime) -> bool:
    """Read one sheet and apply it. True when its products are up to date."""
    conn = _still_connected(db, connection_id)
    if conn is None:
        return False
    url, read_before = str(conn.source_url), conn.last_run_at
    db.rollback()  # the fetch takes seconds: hold no database connection
    try:
        parsed = read_sheet(url)
    except SourceError as exc:
        conn = _still_connected(db, connection_id)
        if conn is not None:
            record_failure(db, conn, f"{exc.code}: {exc}", now)
        return False
    # Meanwhile she may have disconnected it, or pressed «עדכון עכשיו»: then
    # what was read here is older than what the shop already shows.
    conn = _still_connected(db, connection_id)
    if conn is None or conn.last_run_at != read_before:
        return False
    conn.status = "active"  # type: ignore[assignment]  # status is a Column() string on the model; a read that worked makes the source active
    try:
        run = ingest_snapshot(
            db,
            conn,
            parsed.items,
            now,
            unread=None if parsed.unread_overflow else parsed.unread_ids,
            # «Back in stock» emails of a rest day leave with the next run.
            tell_buyers=not is_rest_day(as_utc(now).astimezone(ISRAEL_TZ).date()),
        )
    except IngestRefused:  # the owner pressed «עדכון עכשיו» this very moment
        db.rollback()
        return False
    if run.outcome != "ok":
        return False
    publish_approved_drafts(db, connection_id)
    return True


def _count_failure(
    db: Session, connection_id: UUID, exc: Exception, at: datetime
) -> None:
    """A sheet that raises every day must show as broken, not as active."""
    try:
        conn = _still_connected(db, connection_id)
        if conn is not None:
            record_failure(db, conn, type(exc).__name__, at)
    except Exception:  # noqa: BLE001 — the run goes on to the next sheet
        db.rollback()
        logger.exception("[SHEET-DAILY] a failure was not recorded")


def update_connected_sheets(db: Session, now: datetime | None = None) -> int:
    """Read every due sheet, one after another. One that raises never stops
    the rest. Returns how many were applied."""
    from app.sentry import capture_background_exception

    due = _sheets_to_read(db)
    done = 0
    for connection_id in due:
        at = now or utc_now()
        try:
            done += _update_one(db, connection_id, at)
        except Exception as exc:  # noqa: BLE001 — one sheet never stops the rest
            db.rollback()
            capture_background_exception(exc, task="catalog_daily")
            logger.exception("[SHEET-DAILY] one sheet raised")
            _count_failure(db, connection_id, exc, at)
    logger.info("[SHEET-DAILY] %d of %d sheet(s) applied", done, len(due))
    return done


# REUSES: app/services/staff_invite_expiry.py — heartbeat + register here.
@heartbeat(
    "sheet-daily",
    cron_monitor_config(SHEET_DAILY_CRON, timezone=SHEET_DAILY_TZ),
)
def run_sheet_daily_job() -> None:
    """MEH-4821: read every connected Google Sheet once a day."""
    from app.database import SessionLocal
    from app.sentry import capture_background_exception

    db = SessionLocal()
    try:
        update_connected_sheets(db)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="catalog_daily")
        logger.error("[SHEET-DAILY] run crashed", exc_info=True)
    finally:
        db.close()


def register_sheet_daily(scheduler: Any) -> None:
    """Daily at 09:50 Israel: an hour at which a «back in stock» email may
    reach a buyer. The schedule lives in memory: a deploy at that very minute
    skips the day, and the next day catches up."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_sheet_daily_job,
        CronTrigger.from_crontab(SHEET_DAILY_CRON, timezone=SHEET_DAILY_TZ),
        id="meh_4821_sheet_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=2 * 60 * 60,
    )
