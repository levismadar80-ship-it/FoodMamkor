"""
Module:   holiday_campaigns_job
Purpose:  Run services/holiday_campaigns.send_due every hour from 10:00 to
          19:00 on the Israel clock (MEH-4210), so a campaign never leaves at
          night and a restart costs at most an hour.
Touches:  everything send_due touches.
Does NOT: decide what is due: send_due does. Since MEH-4406 each run first
          lets holiday_campaign_auto approve the coming holiday's campaign.
Related:  app/startup.py (register_scheduler_jobs), app/services/job_heartbeat.py
History:  MEH-4210 (creation, 04/12/2026); MEH-4406 (calendar campaigns)
"""

import logging
from typing import Any

from app.market import MARKET  # MEH-4444
from app.sentry import capture_background_exception
from app.services.job_heartbeat import cron_monitor_config, heartbeat

log = logging.getLogger(__name__)

JOB_ID = "meh_4210_holiday_campaigns"
CAMPAIGN_CRON = "5 10-19 * * *"
CAMPAIGN_TZ = MARKET.time_zone


# REUSES: app/services/product_order_repeat_job.py — heartbeat + fresh session,
# never raises into the scheduler thread.
@heartbeat(
    "holiday-campaigns-hourly", cron_monitor_config(CAMPAIGN_CRON, timezone=CAMPAIGN_TZ)
)
def run_holiday_campaigns() -> None:
    from app.database import SessionLocal
    from app.services.holiday_campaign_auto import ensure_auto_campaigns
    from app.services.holiday_campaigns import send_due

    db = SessionLocal()
    try:
        # MEH-4406: the calendar writes and approves each holiday's campaign
        # (Sapir 14/12: «אוטומטי עם הסכמה»); send_due then sends it.
        try:
            ensure_auto_campaigns(db)
        except Exception as exc:
            db.rollback()
            capture_background_exception(exc, task="holiday_campaigns.auto")
            log.error("[CAMPAIGN-AUTO] crashed", exc_info=True)
        counters = send_due(db)
        log.info("[CAMPAIGN] run complete %s", counters)
    except Exception as exc:
        capture_background_exception(exc, task="holiday_campaigns")
        log.error("[CAMPAIGN] run crashed", exc_info=True)
    finally:
        db.close()


def register_holiday_campaigns(scheduler: Any) -> None:
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_holiday_campaigns,
        CronTrigger.from_crontab(CAMPAIGN_CRON, timezone=CAMPAIGN_TZ),
        id=JOB_ID,
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=1800,
    )
    log.info("[CAMPAIGN] job registered (%s %s)", CAMPAIGN_CRON, CAMPAIGN_TZ)
