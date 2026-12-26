"""
Module:   cart_reminder_job
Purpose:  Run services/cart_reminder.send_due_reminders every hour from 09:20 to 19:20
          on the Israel clock (Refs MEH-4069), so a reminder never leaves at
          night and a restart costs at most an hour.
Touches:  everything send_due_reminders touches.
Does NOT: decide who is due: send_due_reminders does. Sends nothing while ordering on
          the site is off (PRODUCT_ORDERS_ENABLED), since then no business
          takes site orders.
Related:  app/startup.py (register_scheduler_jobs), app/services/job_heartbeat.py
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

import logging
from typing import Any

from app.market import MARKET  # MEH-4444
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

JOB_ID = "meh_4069_cart_reminders"
REMINDER_CRON = "20 9-19 * * *"
REMINDER_TZ = MARKET.time_zone


# REUSES: app/services/holiday_campaigns_job.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "cart-reminders-hourly", cron_monitor_config(REMINDER_CRON, timezone=REMINDER_TZ)
)
def run_cart_reminders() -> None:
    from app.database import SessionLocal
    from app.services.cart_reminder import send_due_reminders

    db = SessionLocal()
    try:
        counters = send_due_reminders(db)
        log.info("[CART-REMINDER] run complete %s", counters)
    except Exception as exc:
        capture_background_exception(exc, task="cart_reminders")
        log.error("[CART-REMINDER] run crashed", exc_info=True)
    finally:
        db.close()


def register_cart_reminders(scheduler: Any) -> bool:
    """Add the job while on-site ordering is on (PRODUCT_ORDERS_ENABLED)."""
    # REUSES: app/services/product_order_repeat_job.py register_order_repeats.
    from apscheduler.triggers.cron import CronTrigger

    from app.services.product_order_guards import product_orders_enabled

    if not product_orders_enabled():
        return False
    scheduler.add_job(
        run_cart_reminders,
        CronTrigger.from_crontab(REMINDER_CRON, timezone=REMINDER_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=1800,
    )
    log.info("[CART-REMINDER] job registered (%s %s)", REMINDER_CRON, REMINDER_TZ)
    return True
