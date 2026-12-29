"""
Module:   data_promises_job
Purpose:  Run services/data_promises.py once a night (03:45 Israel), in a READ
          ONLY transaction, and report each broken promise to Sentry
          (tag ops_alert, read by the daily Claude check).
Touches:  everything services/data_promises.py reads; Sentry.
Does NOT: run outside production, write a row, or email anyone.
Related:  app/startup.py (register_scheduler_jobs); app/services/job_heartbeat.py
History:  MEH-4467 (creation, 27/12/2026)
"""

import logging
from typing import Any

from app.market import MARKET  # MEH-4444
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

JOB_ID = "meh_4467_data_promises"
# 03:45 Israel: after the 02:30 retention purge and the 03:30 image mirror,
# before anyone is up; today's reminders were due last evening.
PROMISES_CRON = "45 3 * * *"
PROMISES_TZ = MARKET.time_zone


# REUSES: app/services/cart_reminder_job.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "data-promises-nightly", cron_monitor_config(PROMISES_CRON, timezone=PROMISES_TZ)
)
def run_data_promises() -> None:
    from app.database import SessionLocal
    from app.services.data_promises import report_broken, run_in_read_only

    db = SessionLocal()
    try:
        broken = run_in_read_only(db)
        report_broken(broken)
        log.info("[DATA-PROMISE] run complete, %d broken", len(broken))
    except Exception as exc:
        capture_background_exception(exc, task="data_promises")
        log.error("[DATA-PROMISE] run crashed", exc_info=True)
    finally:
        db.close()


def register_data_promises(scheduler: Any) -> bool:
    """Add the nightly job, production only (staging holds test data)."""
    # REUSES: app/services/cloudinary_usage_alert.py register_cloudinary_usage_check.
    from apscheduler.triggers.cron import CronTrigger

    from app.services.outbound_guard import is_production

    if not is_production():
        return False
    scheduler.add_job(
        run_data_promises,
        CronTrigger.from_crontab(PROMISES_CRON, timezone=PROMISES_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
    log.info("[DATA-PROMISE] job registered (%s %s)", PROMISES_CRON, PROMISES_TZ)
    return True
