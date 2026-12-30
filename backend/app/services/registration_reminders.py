"""
Module:   registration_reminders
Purpose:  The evening before an event or a one-off workshop, each person who
          signed up on the site gets one reminder with the time, the place and
          her cancel link (MEH-3312). Fewer no-shows; a seat that will not be
          used can still go to someone.
Touches:  registrations (reminder_sent_at stamp), events / experiences
          (read), Resend via registration_emails (after the commit).
Does NOT: remind a recurring workshop's sign-up with no date — "tomorrow" is
          unknown. One booked for a date is reminded the evening before that
          date (MEH-3441). Does not decide the hour
          (services/hebrew_calendar.py, REGISTRATION_REMINDER_CRON).
Related:  services/booking_cancellations.py::registrant_message (same values
          as every registrant email); startup.py::register_scheduler_jobs
History:  MEH-3312 (creation); MEH-3441 (dated workshop sign-ups);
          MEH-4467 (its job moved here from startup.py; Shabbat and festivals;
          an item put off after its reminder is reminded again; a place
          nobody took goes to the next in line)
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Registration
from app.sentry import capture_background_exception
from app.services.booking_cancellations import is_test_item, registrant_message
from app.services.hebrew_calendar import is_evening_run
from app.services.job_heartbeat import (
    EVENING_REMINDER_HOUR,
    REGISTRATION_REMINDER_CRON,
    REGISTRATION_REMINDER_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.registration_emails import send_registration_reminder
from app.services.registration_waitlist import pass_on_missed_offers
from app.utils.clock import israel_day_start, israel_today, utc_now

logger = logging.getLogger(__name__)


def _due(db: Session, tomorrow: date) -> list[tuple[Registration, Event | Experience]]:
    """Active sign-ups to a live item happening tomorrow, not yet reminded of
    it. Locked with SKIP LOCKED so two schedulers never mail one row twice."""
    out: list[tuple[Registration, Event | Experience]] = []
    # A reminder goes out only the day before, so one sent on an earlier day was
    # for a date the item had before it moved (MEH-4467). Read here, and not
    # cleared on the edit, so every way of moving a date is covered.
    not_told = or_(
        Registration.reminder_sent_at.is_(None),
        Registration.reminder_sent_at < israel_day_start(tomorrow - timedelta(days=1)),
    )
    events = (
        db.query(Registration, Event)
        .join(Event, Registration.event_id == Event.id)
        .filter(
            Registration.status == "registered",
            not_told,
            Event.event_date == tomorrow,
            Event.is_active.is_(True),
        )
        .with_for_update(of=Registration, skip_locked=True)
        .all()
    )
    out.extend((r, e) for r, e in events)
    experiences = (
        db.query(Registration, Experience)
        .join(Experience, Registration.experience_id == Experience.id)
        .filter(
            Registration.status == "registered",
            not_told,
            Experience.event_date == tomorrow,
            Experience.is_active.is_(True),
            # MEH-4467 (24): an edit in review does not call the day off.
            Experience.status != "rejected",
            Experience.is_recurring.isnot(True),
        )
        .with_for_update(of=Registration, skip_locked=True)
        .all()
    )
    out.extend((r, x) for r, x in experiences)
    # MEH-3441: a sign-up for a date of a recurring workshop.
    dated = (
        db.query(Registration, Experience)
        .join(Experience, Registration.experience_id == Experience.id)
        .filter(
            Registration.status == "registered",
            not_told,
            Registration.session_date == tomorrow,
            Experience.is_active.is_(True),
            # MEH-4467 (24): an edit in review does not call the day off.
            Experience.status != "rejected",
            Experience.is_recurring.is_(True),
        )
        .with_for_update(of=Registration, skip_locked=True)
        .all()
    )
    out.extend((r, x) for r, x in dated)
    return out


def send_registration_reminders(db: Session, today: date | None = None) -> int:
    """Stamp, commit, then send. Returns how many reminders went out."""
    tomorrow = (today or israel_today()) + timedelta(days=1)
    now = utc_now()
    queued: list[tuple[str, Any, bool]] = []
    for reg, item in _due(db, tomorrow):
        reg.reminder_sent_at = now  # type: ignore[assignment]
        if reg.email:
            queued.append(
                (str(reg.email), registrant_message(reg, item), is_test_item(item))
            )
    db.commit()
    # After the commit: a crash mid-send never re-sends the rows already
    # stamped (a lost reminder beats a doubled one).
    sent = 0
    for to, message, test_cause in queued:
        # MEH-3312: one row that fails to build or send never drops the rest
        # of the evening — every row is already stamped, nothing retries.
        try:
            send_registration_reminder(to, message, test_cause=test_cause)
            sent += 1
        except Exception:  # noqa: BLE001 — logged; the next row still goes out
            logger.exception("registration reminder failed")
    return sent


# MEH-3155: Sentry Crons heartbeat — a missed evening raises an issue.
@heartbeat(
    "registration-reminder-daily",
    cron_monitor_config(REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ),
)
def run_registration_reminder_job() -> None:
    """MEH-3312: the evening-before reminder to on-site registrants. At the
    day's one hour (hebrew_calendar). Fresh session per run; any exception is
    swallowed so the scheduler thread never dies."""
    if not is_evening_run(EVENING_REMINDER_HOUR, late=3):
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        sent = send_registration_reminders(db)
        passed_on = pass_on_missed_offers(db)
        logger.info(
            "[REG-REMINDER] daily run complete sent=%s passed_on=%s", sent, passed_on
        )
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="registration_reminder")
        logger.error("[REG-REMINDER] daily run crashed", exc_info=True)
    finally:
        db.close()


def register_registration_reminders(scheduler: Any) -> None:
    """Add the job to the scheduler (startup.register_scheduler_jobs)."""
    from apscheduler.triggers.cron import CronTrigger

    # MEH-3312: evening-before reminder, 17:00 Israel, noon before a rest day and
    # 21:00 when it is over (the zone travels with the schedule, so DST moves the
    # UTC fire time). coalesce + a 3h grace: a deploy over the hour sends it a
    # little late rather than skipping the day.
    scheduler.add_job(
        run_registration_reminder_job,
        CronTrigger.from_crontab(
            REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ
        ),
        id="meh_3312_registration_reminder_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=3 * 3600,
    )
