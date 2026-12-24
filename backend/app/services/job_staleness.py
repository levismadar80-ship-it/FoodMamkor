"""
Module:   job_staleness
Purpose:  Free replacement for the Sentry cron monitors the $0 plan does not
          allow. Every @heartbeat job records its last successful run; a
          checker job reports a registered job that is overdue: a Sentry
          warning tagged ops_alert (MEH-3705), or an email to the admin when
          Sentry is not active.
          Also watches the nightly DB backup, which runs in its own Railway
          service and writes the same row (OUTSIDE_JOBS).
Touches:  admin_settings (keys `job_ok:<slug>`, `job_stale_alerted:<slug>`,
          `job_watch_since:<slug>`),
          Sentry via services/ops_alert.py, or Resend via services/email.py
          when Sentry is off (one alert per overdue job per Israel day).
Does NOT: replace Sentry for the scheduler as a whole — `auto-reply-watchdog`
          keeps the plan's one Sentry cron monitor, and that is what notices a
          dead scheduler thread (this checker runs on the same thread). Does
          NOT check a job that is not registered (a flag-gated job that is
          off is not overdue). Does NOT run outside production. Does NOT
          see a run that "succeeded" while failing inside: a job that swallows
          its own exceptions returns normally and is recorded (same limit as
          the Sentry check-in). It catches jobs that stop running or hang.
          Does NOT confirm delivery: send_email is fail-open, so a failed send
          still marks the day alerted and the next email is tomorrow's.
Related:  app/services/job_heartbeat.py (`heartbeat` calls `record_ok`);
          app/startup.py `register_scheduler_jobs` (registers the checker);
          docs/audits/2026-11-sentry-crons.md §4.
History:  MEH-3332 (creation, 18/11/2026 — Sentry Developer plan: 1 cron
          monitor, 8 jobs; seven ran with no monitoring at all); MEH-3705
          (Sentry instead of the admin's inbox; email kept as fallback);
          14/12/2026 a day-of-month cron gets a monthly max age; MEH-3533
          (the nightly backup joins, 22/12/2026).
"""

from __future__ import annotations

import logging
from datetime import UTC, datetime, timedelta
from typing import Any

from app.config import settings
from app.services.ops_alert import report_ops_alert
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)

OK_KEY = "job_ok:{slug}"
ALERTED_KEY = "job_stale_alerted:{slug}"
WATCH_SINCE_KEY = "job_watch_since:{slug}"
CHECK_INTERVAL_MINUTES = 30

# A daily job is overdue 26 h after its last success: one day plus the same
# two-hour margin the Sentry config gives it (job_heartbeat._DAILY_MARGIN_MIN),
# so a deploy over the fire time does not alert on its own.
_DAILY = timedelta(hours=26)
_WEEKLY = timedelta(days=7, hours=2)
# A job limited to some days of the month (e.g. "0 5 1-3 * *", MEH-3413):
# the longest gap between two runs is a month, plus the same margin. Before
# this, such a cron read as daily and alerted every month from the 4th
# (Sentry MEHAMAKOR-BACKEND-2G, 14/12/2026).
_MONTHLY = timedelta(days=31, hours=2)
# An interval job: six missed ticks, never under 30 minutes.
_INTERVAL_TICKS = 6
_INTERVAL_FLOOR = timedelta(minutes=30)
_CRON_FIELDS = 5
_DOM_FIELD = 2
_DOW_FIELD = 4

# Jobs that do not run on the backend's scheduler. The backup cron service
# writes `job_ok:production-db-backup` itself after a verified upload
# (scripts/backup_production_db.py `record_last_ok`); its schedule is in
# .railway/railway.ts.
OUTSIDE_JOBS: tuple[tuple[str, dict[str, Any]], ...] = (
    (
        "production-db-backup",
        {"schedule": {"type": "crontab", "value": "0 23 * * *"}},
    ),
)


def max_age(monitor_config: dict[str, Any]) -> timedelta:
    """How long after its last success a job counts as overdue."""
    schedule = monitor_config["schedule"]
    if schedule["type"] == "interval":
        return max(
            timedelta(minutes=int(schedule["value"]) * _INTERVAL_TICKS),
            _INTERVAL_FLOOR,
        )
    fields = str(schedule["value"]).split()
    if len(fields) == _CRON_FIELDS and fields[_DOW_FIELD] != "*":
        return _WEEKLY
    if len(fields) == _CRON_FIELDS and fields[_DOM_FIELD] != "*":
        return _MONTHLY
    return _DAILY


def _now() -> datetime:
    return datetime.now(UTC)


def _read(db: Any, key: str) -> str | None:
    from app.models import AdminSetting

    row = db.get(AdminSetting, key)
    return row.value if row is not None else None


def _read_time(db: Any, key: str) -> datetime | None:
    """The stored time, or None when the row is missing or unreadable."""
    raw = _read(db, key)
    try:
        return as_utc(datetime.fromisoformat(raw)) if raw else None
    except (ValueError, OverflowError):
        return None


def _write(db: Any, key: str, value: str) -> None:
    from app.models import AdminSetting

    row = db.get(AdminSetting, key)
    if row is None:
        db.add(AdminSetting(key=key, value=value))
    else:
        row.value = value
    db.commit()


def record_ok(slug: str, *, now: datetime | None = None) -> None:
    """Remember that `slug` just finished successfully. Never raises: a
    failure here must not fail the job (same contract as the check-in)."""
    from app.database import SessionLocal

    try:
        db = SessionLocal()
        try:
            _write(db, OK_KEY.format(slug=slug), (now or _now()).isoformat())
        finally:
            db.close()
    except Exception:  # bookkeeping must never fail the job
        logger.warning(
            "[JOB-STALENESS] could not record ok for %s", slug, exc_info=True
        )


def overdue_slugs(
    db: Any,
    jobs: list[tuple[str, dict[str, Any]]],
    *,
    booted_at: datetime,
    now: datetime,
) -> list[str]:
    """The registered jobs with no success within their max age.

    The clock starts at the later of the last success and this process's
    boot: a job that never ran is measured from boot, and a long outage does
    not alert the moment the service comes back.
    """
    late: list[str] = []
    for slug, config in jobs:
        # No row, or an unreadable one: measure from boot, never crash.
        last = _read_time(db, OK_KEY.format(slug=slug)) or booted_at
        if now - max(last, booted_at) > max_age(config):
            late.append(slug)
    return late


def overdue_outside_slugs(db: Any, *, now: datetime) -> list[str]:
    """The OUTSIDE_JOBS with no success within their max age.

    Our own boot does not restart this clock: these jobs run in another
    service, and on a day with several deploys a clock that restarts at boot
    would never reach 26 h. A job with no success yet is measured from the
    first time we looked for it, which is stored.
    """
    late: list[str] = []
    for slug, config in OUTSIDE_JOBS:
        since = _read_time(db, OK_KEY.format(slug=slug))
        if since is None:
            watch_key = WATCH_SINCE_KEY.format(slug=slug)
            since = _read_time(db, watch_key)
            if since is None:
                _write(db, watch_key, now.isoformat())
                continue
        if now - since > max_age(config):
            late.append(slug)
    return late


def _alert(db: Any, slug: str, today: str, last_ok: str | None) -> None:
    from app.services.email import send_email

    if _read(db, ALERTED_KEY.format(slug=slug)) == today:
        return
    # MEH-3705: Sentry first, so the daily Claude check sees it and the admin
    # does not have to relay it. The email below is the fallback for a
    # process with no active Sentry client.
    if report_ops_alert(
        "job-stale",
        slug,
        f"background job overdue: {slug}",
        {"last_ok": last_ok or "none recorded"},
    ):
        _write(db, ALERTED_KEY.format(slug=slug), today)
        logger.warning("[JOB-STALENESS] %s overdue — sent to Sentry", slug)
        return
    if not settings.admin_email:
        logger.warning(
            "[JOB-STALENESS] ADMIN_EMAIL not set — %s overdue, no email", slug
        )
        return
    send_email(
        settings.admin_email,
        f"מהמקור - משימת רקע לא רצה בזמן: {slug}",
        f"המשימה {slug} לא הסתיימה בהצלחה בזמן שנקבע לה.\n"
        f"ריצה מוצלחת אחרונה: {last_ok or 'לא נרשמה'}.\n\n"
        "כדאי לבדוק את הלוגים ב-Railway. המייל הזה נשלח פעם אחת ביום לכל משימה.",
        kind="admin_ops_alert",
    )
    _write(db, ALERTED_KEY.format(slug=slug), today)
    logger.warning("[JOB-STALENESS] %s overdue — admin emailed", slug)


def check_jobs(
    jobs: list[tuple[str, dict[str, Any]]],
    *,
    booted_at: datetime,
    now: datetime | None = None,
) -> list[str]:
    """Report each overdue job once per Israel day (Sentry, or an email to
    the admin when Sentry is off, MEH-3705). Returns the overdue slugs."""
    from app.database import SessionLocal
    from app.utils.clock import israel_today

    now = now or _now()
    db = SessionLocal()
    try:
        late = overdue_slugs(db, jobs, booted_at=booted_at, now=now)
        late += overdue_outside_slugs(db, now=now)
        today = israel_today().isoformat()
        for slug in late:
            try:
                _alert(db, slug, today, _read(db, OK_KEY.format(slug=slug)))
            except Exception:  # one job's alert must not silence the others
                db.rollback()
                logger.warning(
                    "[JOB-STALENESS] alert for %s failed", slug, exc_info=True
                )
        return late
    finally:
        db.close()
