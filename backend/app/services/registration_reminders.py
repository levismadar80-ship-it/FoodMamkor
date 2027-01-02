"""
Module:   registration_reminders
Purpose:  The evening before an event or a one-off workshop, each person who
          signed up on the site gets one reminder with the time, the place and
          her cancel link (MEH-3312). Fewer no-shows; a seat that will not be
          used can still go to someone. The same evening, the business of a
          workshop two days ahead with fewer people than its minimum gets
          one email (MEH-4467). And the evening after its last day, one email
          that asks how it was, with a link to write a review (MEH-4467,
          review_requested_at).
Touches:  registrations (reminder_sent_at, review_requested_at stamps), events
          / users / producer_reviews / the order outbox (read), experiences
          (min_notice_for stamp), Resend via registration_emails (after the
          commit).
Does NOT: cancel a workshop below its minimum: the business decides, and its
          cancel already mails the registrants. Does not remind a recurring
          workshop's sign-up with no date — "tomorrow" is unknown. One
          booked for a date is reminded the evening before that date
          (MEH-3441). Does not decide the hour
          (services/hebrew_calendar.py, REGISTRATION_REMINDER_CRON).
Related:  services/booking_cancellations.py::registrant_message (same values
          as every registrant email); startup.py::register_scheduler_jobs
History:  MEH-3312 (creation); MEH-3441 (dated workshop sign-ups);
          MEH-4467 (its job moved here from startup.py; Shabbat and festivals;
          an item put off after its reminder is reminded again; a place
          nobody took goes to the next in line; the review email, 29/12/2026,
          wording approved by Sapir; the email about a workshop below its
          minimum)
"""

from __future__ import annotations

import logging
from datetime import date, time, timedelta
from typing import Any, NamedTuple

from sqlalchemy import func, or_, text
from sqlalchemy.orm import Session

from app.config import settings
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
from app.services.email_dates import in_sentence_he
from app.services.email_one_a_day import got_one_today
from app.services.experience_sessions import taken, upcoming
from app.services.hebrew_calendar import is_evening_run
from app.services.job_heartbeat import (
    EVENING_REMINDER_HOUR,
    REGISTRATION_REMINDER_CRON,
    REGISTRATION_REMINDER_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.producer_listing import is_business, is_business_row
from app.services.registration_emails import (
    send_owner_below_minimum,
    send_registration_reminder,
    send_registration_review_request,
)
from app.services.registration_waitlist import pass_on_missed_offers
from app.services.registrations import registered_counts
from app.services.retention_purge import last_day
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


def _to_ask_after(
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
    # By address alone: one phone can sign up two people, each with her own.
    if asked_after_signup(db, producer.id, email=email):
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
    asked: set[str] = set()  # this run's own emails are not in the log yet
    for reg, item in _to_ask_after(db, today or israel_today()):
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
        address = str(reg.email).strip().lower()
        phone: Any = reg.phone
        if _wants_no_request(db, address, phone, producer):
            continue
        # One email that can wait a day (Sapir 30/12/2026). Not stamped, so she
        # is asked on the next evening, up to REVIEW_REQUEST_DAYS after the date.
        if address in asked or got_one_today(db, address, now):
            continue
        try:
            message = registrant_message(reg, item)
            link = review_invite_url(producer, message.locale, now)
        except Exception:  # noqa: BLE001 — logged; one row never holds the rest
            logger.exception("registration review request could not be built")
            continue
        asked.add(address)
        reg.review_requested_at = now  # type: ignore[assignment]  # review_requested_at is a Column() datetime; mypy types the field as Column[datetime]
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


# How far ahead the business hears: time to tell people, and to cancel.
MINIMUM_NOTICE_DAYS = 2


class _Occasion(NamedTuple):
    at: time | None
    signed_up: int  # on the site
    off_site: int  # the business's own count


def _occasions(db: Session, ex: Experience, day: date) -> list[_Occasion]:
    """What takes place on `day`: each of a recurring workshop's dates there,
    or the workshop itself (a course by its first meeting)."""
    if not ex.is_recurring:
        signed_up = registered_counts(db, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[list-item, call-overload]  # experiences.id is the primary key, a UUID at run time; mypy sees Column[UUID]
        return [_Occasion(ex.event_time, signed_up, int(ex.participants_count or 0))]  # type: ignore[arg-type]  # _Occasion takes None for a workshop with no hour; mypy sees Column[time]
    counts = taken(db, ex)
    out: list[_Occasion] = []
    for s in upcoming(ex):
        if s["date"] == day.isoformat():
            at = time.fromisoformat(s["time"])
            out.append(_Occasion(at, counts.get((day, at), 0), s["participants_count"]))
    return out


def send_minimum_notices(db: Session, today: date | None = None) -> int:
    """MEH-4467: the page says «נפתחת ב-N נרשמים לפחות», and nobody was told
    when N was not reached. Stamp, commit, then send. Returns how many emails
    went out. Only sign-ups on the site: with another method the site does not
    know how many joined."""
    day = (today or israel_today()) + timedelta(days=MINIMUM_NOTICE_DAYS)
    # The query below may wait for a save that is asking the AI, longer than a
    # statement usually may; cancelled there, no business would be told.
    db.execute(text("SET LOCAL statement_timeout = '120s'"))
    workshops = (
        db.query(Experience)
        .join(User, Experience.host_user_id == User.id)
        .join(Producer, User.producer_id == Producer.id)
        .filter(
            # A minimum of 1 is not shown on the page either.
            Experience.min_participants > 1,
            Experience.registration_method == "site_form",
            User.email.isnot(None),
            Experience.is_active.is_(True),
            Experience.status != "rejected",
            is_business(),
            or_(Experience.is_recurring.is_(True), Experience.event_date == day),
            Experience.min_notice_for.is_distinct_from(day),
        )
        # Waits for a save in progress: the job looks at a day once, so a
        # skipped row would never be told. The stamp keeps it to one email.
        .with_for_update(of=Experience)
        .all()
    )
    dashboard = f"{settings.frontend_url}/producer/dashboard/experiences"
    told: list[Any] = []
    queued: list[tuple[dict[str, Any], bool]] = []
    for ex in workshops:
        for at, signed_up, off_site in _occasions(db, ex, day):
            people = signed_up + off_site
            # Not on the site now, and nobody signed up there: no one was
            # promised. An edit in review does not hide those who did.
            shown = ex.status == "approved" or signed_up > 0
            if not shown or people >= ex.min_participants:
                continue
            told.append(ex.id)
            mail: dict[str, Any] = {
                "to": str(ex.host.email),
                "title": str(ex.title or ""),
                "when": in_sentence_he(day, at),
                "people": people,
                "minimum": int(ex.min_participants),
                # One date is called off by taking it off the list in the
                # form; «ביטול» in the list calls off every date.
                "dates_url": f"{dashboard}/{ex.id}/edit" if ex.is_recurring else "",
                "manage_url": dashboard,
            }
            queued.append((mail, is_test_item(ex)))
    if told:
        # updated_at stays: an admin's approve is refused when it moves.
        db.query(Experience).filter(Experience.id.in_(told)).update(
            {"min_notice_for": day, "updated_at": Experience.updated_at},
            synchronize_session=False,
        )
    db.commit()
    sent = 0
    for mail, test_cause in queued:
        try:
            send_owner_below_minimum(**mail, test_cause=test_cause)
            sent += 1
        except Exception:  # noqa: BLE001 — logged; the next one still goes out
            logger.exception("workshop minimum notice failed")
    return sent


# MEH-3155: Sentry Crons heartbeat — a missed evening raises an issue.
@heartbeat(
    "registration-reminder-daily",
    cron_monitor_config(REGISTRATION_REMINDER_CRON, timezone=REGISTRATION_REMINDER_TZ),
)
def run_registration_reminder_job() -> None:
    """MEH-3312: the evening-before reminder to on-site registrants, the emails
    about workshops below their minimum, and the review request the evening
    after (MEH-4467). At the day's one hour (hebrew_calendar). Fresh session per
    run; any exception is swallowed so the scheduler thread never dies."""
    if not is_evening_run(EVENING_REMINDER_HOUR, late=3):
        return
    from app.database import SessionLocal

    db = SessionLocal()
    try:
        # Each part on its own: one that fails does not cost the others their evening.
        for part in (
            send_registration_reminders,
            send_minimum_notices,
            pass_on_missed_offers,
            send_review_requests,
        ):
            try:
                logger.info("[REG-REMINDER] %s sent=%s", part.__name__, part(db))
            except Exception as exc:  # noqa: BLE001 — reported; the next part runs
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
