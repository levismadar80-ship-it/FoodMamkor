"""
Module:   registration_reminders
Purpose:  The evening before an event or a one-off workshop, each person who
          signed up on the site gets one reminder with the time, the place and
          her cancel link (MEH-3312). Fewer no-shows; a seat that will not be
          used can still go to someone. And the evening after its last day,
          one email that asks how it was, with a link to write a review
          (MEH-4467, review_requested_at).
Touches:  registrations (reminder_sent_at, review_requested_at stamps), events
          / experiences / users / producer_reviews / the order outbox (read),
          Resend via registration_emails (after the commit).
Does NOT: remind a recurring workshop's sign-up with no date — "tomorrow" is
          unknown. One booked for a date is reminded the evening before that
          date (MEH-3441). Does not decide the hour
          (services/hebrew_calendar.py, REGISTRATION_REMINDER_CRON).
Related:  services/booking_cancellations.py::registrant_message (same values
          as every registrant email); startup.py::register_scheduler_jobs
History:  MEH-3312 (creation); MEH-3441 (dated workshop sign-ups);
          MEH-4467 (its job moved here from startup.py; Shabbat and festivals;
          an item put off after its reminder is reminded again; the review
          email, 29/12/2026, wording approved by Sapir)
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.models import (
    Event,
    Experience,
    Producer,
    ProducerReview,
    Registration,
    User,
)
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
from app.services.registration_emails import (
    send_registration_reminder,
    send_registration_review_request,
)
from app.services.retention_purge import last_day
from app.services.producer_listing import is_business_row
from app.services.review_asked import asked_after_order, asked_after_signup
from app.services.review_conflicts import works_at
from app.services.review_invite import review_invite_url
from app.utils.clock import israel_day_start, israel_today, utc_now

logger = logging.getLogger(__name__)

# A run that failed or was skipped is caught up; older than this, «how was it»
# comes too late to ask.
REVIEW_REQUEST_DAYS = 3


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


def _took_place(
    db: Session, today: date
) -> list[tuple[Registration, Event | Experience]]:
    """Sign-ups not asked yet, to an item whose last day was in the last
    REVIEW_REQUEST_DAYS. A cancelled item cancels its sign-ups, so `registered`
    says it took place; whoever the owner marked «לא הגיע» is not asked. Locked
    like `_due`."""
    first, last = today - timedelta(days=REVIEW_REQUEST_DAYS), today - timedelta(days=1)
    asks = (
        Registration.status == "registered",
        Registration.attendance.is_distinct_from("no_show"),
        Registration.review_requested_at.is_(None),
    )
    out: list[tuple[Registration, Event | Experience]] = []
    events = (
        db.query(Registration, Event)
        .join(Event, Registration.event_id == Event.id)
        .filter(*asks, last_day(Event).between(first, last))
        .order_by(Registration.created_at)
        .with_for_update(of=Registration, skip_locked=True)
        .all()
    )
    out.extend((r, e) for r, e in events)
    workshops = (
        db.query(Registration, Experience)
        .join(Experience, Registration.experience_id == Experience.id)
        .filter(
            *asks,
            # An edit in review does not undo a workshop that took place.
            Experience.status != "rejected",
            or_(
                Registration.session_date.between(first, last),
                # A regular workshop's own date is its first meeting, and says
                # nothing about a sign-up with no date.
                Registration.session_date.is_(None)
                & Experience.is_recurring.isnot(True)
                & last_day(Experience).between(first, last),
            ),
        )
        .order_by(Registration.created_at)
        .with_for_update(of=Registration, skip_locked=True)
        .all()
    )
    out.extend((r, x) for r, x in workshops)
    return out


def _wants_no_request(
    db: Session, email: str, phone: str | None, producer: Producer
) -> bool:
    """One «איך היה?» per person per business, like the one after an order
    (product_order_handed_message.review_refusal), and none to who already wrote or
    whose review of this business would be refused (reviews._check_reviewable)."""
    if asked_after_signup(db, producer.id, email=email, phone=phone):
        return True
    if asked_after_order(db, producer.id, phone=phone):
        return True
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if user is None:
        return False
    if user.is_blocked or producer.id in (user.producer_id, works_at(db, user)):
        return True
    wrote = (
        db.query(ProducerReview.id)
        .filter(
            ProducerReview.producer_id == producer.id,
            ProducerReview.user_id == user.id,
        )
        .first()
    )
    return wrote is not None or asked_after_order(db, producer.id, user_id=user.id)


def send_review_requests(db: Session, today: date | None = None) -> int:
    """MEH-4467: «איך היה?» to who signed up, the evening after. Stamp, commit,
    then send, as above. Returns how many went out."""
    now = utc_now()
    queued: list[tuple[str, Any, str, bool]] = []
    for reg, item in _took_place(db, today or israel_today()):
        producer = (
            item.producer
            if isinstance(item, Event)
            else (item.host.producer if item.host else None)
        )
        # The review page opens only for a live business: a private host has
        # none, and an organizer takes no reviews (ADR-036).
        if producer is None or not reg.email:
            continue
        if not is_business_row(producer):
            continue
        phone: Any = reg.phone
        if _wants_no_request(db, str(reg.email).lower(), phone, producer):
            continue
        try:
            message = registrant_message(reg, item)
            link = review_invite_url(producer, message.locale, now)
        except Exception:  # noqa: BLE001 — logged; one row never holds the rest
            logger.exception("registration review request could not be built")
            continue
        reg.review_requested_at = now  # type: ignore[assignment]
        db.flush()  # her second sign-up in this same run finds the stamp
        queued.append((str(reg.email), message, link, is_test_item(item)))
    db.commit()
    sent = 0
    for to, message, link, test_cause in queued:
        try:
            send_registration_review_request(to, message, link, test_cause=test_cause)
            sent += 1
        except Exception:  # noqa: BLE001 — logged; the next row still goes out
            logger.exception("registration review request failed")
    return sent


# MEH-3155: Sentry Crons heartbeat — a missed evening raises an issue.
@heartbeat(
    "registration-reminder-daily",
    cron_monitor_config(REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ),
)
def run_registration_reminder_job() -> None:
    """MEH-3312: the evening-before reminder to on-site registrants, and the
    review request the evening after (MEH-4467). At the
    day's one hour (hebrew_calendar). Fresh session per run; any exception is
    swallowed so the scheduler thread never dies."""
    if not is_evening_run(EVENING_REMINDER_HOUR, late=3):
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        # Each half on its own: one that fails does not cost the other its evening.
        for half in (send_registration_reminders, send_review_requests):
            try:
                logger.info("[REG-REMINDER] %s sent=%s", half.__name__, half(db))
            except Exception as exc:  # noqa: BLE001 — reported; the next half runs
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
