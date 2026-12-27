"""
Module:   delivery_waitlist_job
Purpose:  Once a day (10:20 Israel, never on Shabbat or a festival) run
          delivery_waitlist.notify_reached: whoever asked «תודיעו לי כשתגיעו
          ל{עיר}» and was not told yet gets her one email if the business is on
          the site and delivers there now.
Touches:  what delivery_waitlist.notify_reached touches (delivery_waitlist
          rows, email).
Does NOT: replace the immediate email when an owner adds a town, or mail anyone
          twice (`notified_at`).
Related:  services/delivery_waitlist.py · app/startup.py ·
          services/job_heartbeat.py
History:  MEH-4467 (creation, 27/12/2026)
"""

import logging
from typing import Any

from app.market import MARKET
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

WAITLIST_CATCHUP_CRON = "20 10 * * *"
WAITLIST_CATCHUP_TZ = MARKET.time_zone


# REUSES: app/services/document_expiry_email.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "delivery-waitlist-daily",
    cron_monitor_config(WAITLIST_CATCHUP_CRON, timezone=WAITLIST_CATCHUP_TZ),
)
def run_delivery_waitlist_catchup() -> None:
    from app.database import SessionLocal
    from app.services import delivery_waitlist
    from app.services.hebrew_calendar import is_rest_day
    from app.utils.clock import israel_today

    if is_rest_day(israel_today()):
        return
    db = SessionLocal()
    try:
        due = delivery_waitlist.notify_reached(db)
        log.info("[DELIVERY-WAITLIST] run complete, %d due", due)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="delivery_waitlist_catchup")
        log.error("[DELIVERY-WAITLIST] run crashed", exc_info=True)
    finally:
        db.close()


def register_delivery_waitlist_catchup(scheduler: Any) -> None:
    """MEH-4467: daily at 10:20 Israel."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_delivery_waitlist_catchup,
        CronTrigger.from_crontab(WAITLIST_CATCHUP_CRON, timezone=WAITLIST_CATCHUP_TZ),
        id="meh_4467_delivery_waitlist_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3600,
    )
