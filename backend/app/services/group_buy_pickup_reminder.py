"""
Module:   group_buy_pickup_reminder
Purpose:  The reminder before pickup (MEH-3610): once per funded group buy,
          the evening before its pickup window, each participant gets the time,
          the place and the notes.
Touches:  group_buys (pickup_reminder_sent_at), group_buy_commits + users
          (read, recipients), Resend via group_buy_notifications.
Does NOT: remind a group with no pickup window, a delivery-only group, an open
          or closed one, or a business that is no longer public; never mails
          the business (it set the time).
Related:  startup.register_scheduler_jobs · hebrew_calendar.py (the hour) ·
          registration_reminders.py (the evening-before shape, MEH-3312) ·
          group_buy_expiry.py (lock + outbox shape)
History:  MEH-3610 (creation); MEH-4467 (its job moved here from
          startup.py; Shabbat and festivals; a place nobody took goes to
          the next in line)
"""

from __future__ import annotations

import logging
from datetime import datetime, time, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import GroupBuy, Producer
from app.sentry import capture_background_exception
from app.services.buyer_language import Worded
from app.services.group_buy_capacity import pass_on_missed_places
from app.services.group_buy_expiry import member_emails
from app.services.group_buy_notifications import notify_pickup_reminder
from app.services.group_buy_pickup_place import pickup_text
from app.services.group_buy_pickup_text import is_delivery_only
from app.services.group_buy_price_text import own_order_lines
from app.services.hebrew_calendar import is_evening_run
from app.services.job_heartbeat import (
    EVENING_REMINDER_HOUR,
    GROUP_BUY_PICKUP_REMINDER_CRON,
    GROUP_BUY_PICKUP_REMINDER_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.producer_listing import is_business
from app.utils.clock import ISRAEL_TZ, utc_now
from app.sentry import one_row
from app.models.utc_datetime import as_utc

logger = logging.getLogger(__name__)


def _until_end_of_tomorrow(now: datetime) -> datetime:
    """Naive UTC for the end of tomorrow on the Israel clock: a run
    covers tomorrow's pickups, and any later today it has not mailed yet."""
    local = as_utc(now).astimezone(ISRAEL_TZ)
    end_local = datetime.combine(local.date() + timedelta(days=2), time(0), ISRAEL_TZ)
    return end_local.astimezone(timezone.utc)


def send_pickup_reminders(db: Session, now: datetime | None = None) -> int:
    """Stamp and mail every due group; return how many groups were reminded.

    Idempotent: the stamp is set in the same commit that selects the row (SKIP
    LOCKED), and the mail goes out after it, so a second run selects nothing
    and a crash after the commit loses a reminder rather than doubling it.
    The stamp is cleared when the pickup time moves (settings), so a moved
    pickup is reminded again. Someone who joins after the reminder went out
    gets none: her join email already carries the pickup time.
    """
    now = now or utc_now()
    due = (
        db.query(GroupBuy)
        .join(Producer, GroupBuy.producer_id == Producer.id)
        .filter(
            is_business(),
            GroupBuy.status == "funded",
            GroupBuy.pickup_reminder_sent_at.is_(None),
            GroupBuy.pickup_starts_at.isnot(None),
            GroupBuy.pickup_starts_at > now,
            GroupBuy.pickup_starts_at < _until_end_of_tomorrow(now),
        )
        .with_for_update(of=GroupBuy, skip_locked=True)
        .all()
    )
    outbox: list[tuple[str, str, str, str, Worded, bool, Worded]] = []
    reminded = 0
    for gb in due:
        with one_row(db, "group_buy_pickup_reminder", str(gb.id)):
            gb.pickup_reminder_sent_at = now  # type: ignore[assignment]
            if is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note):  # type: ignore[arg-type]
                continue  # nobody comes to pick up; stamped so it is not re-read
            producer = gb.producer
            pickup = pickup_text(gb)
            orders = own_order_lines(db, gb)
            mails = [
                (
                    email,
                    str(gb.title),
                    str(producer.name if producer else ""),
                    str(gb.id),
                    pickup,
                    bool(producer and producer.is_test),  # MEH-2952
                    orders.get(email, ""),
                )
                for email in member_emails(db, gb)
            ]
            db.flush()
            outbox += mails
            reminded += 1
    db.commit()
    for email, title, name, gb_id, pickup, test_cause, order in outbox:
        try:
            notify_pickup_reminder(
                email, title, name, gb_id, pickup, test_cause=test_cause, order=order
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception("[group-buy] pickup reminder to a participant failed")
    if reminded:
        logger.info("[group-buy] pickup reminders for %d group buy(s)", reminded)
    return reminded


# MEH-3610: the evening reminder before a group buy's pickup.
@heartbeat(
    "group-buy-pickup-reminder-daily",
    cron_monitor_config(
        GROUP_BUY_PICKUP_REMINDER_CRON, timezone=GROUP_BUY_PICKUP_REMINDER_TZ
    ),
)
def run_group_buy_pickup_reminder_job() -> None:
    """MEH-3610: mail each participant of a funded group before its pickup. At
    the day's one hour (hebrew_calendar). Fresh session per run; any exception is
    swallowed so the scheduler thread never dies. The stamp makes a rerun send
    nothing twice."""
    if not is_evening_run(EVENING_REMINDER_HOUR, late=3):
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        count = send_pickup_reminders(db)
        passed_on = pass_on_missed_places(db)
        logger.info(
            "[GROUP-BUY-PICKUP] daily run complete reminded=%s passed_on=%s",
            count,
            passed_on,
        )
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="group_buy_pickup_reminder")
        logger.error("[GROUP-BUY-PICKUP] daily run crashed", exc_info=True)
    finally:
        db.close()


def register_pickup_reminders(scheduler: Any) -> None:
    """Add the job to the scheduler (startup.register_scheduler_jobs)."""
    from apscheduler.triggers.cron import CronTrigger

    # MEH-3610: the group-buy pickup reminder, at MEH-3312's hours.
    scheduler.add_job(
        run_group_buy_pickup_reminder_job,
        CronTrigger.from_crontab(
            GROUP_BUY_PICKUP_REMINDER_CRON, timezone=GROUP_BUY_PICKUP_REMINDER_TZ
        ),
        id="meh_3610_group_buy_pickup_reminder_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
