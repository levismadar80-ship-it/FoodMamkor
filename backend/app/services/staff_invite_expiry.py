# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   staff_invite_expiry
Purpose:  An invite to the order staff that nobody accepted lapses after 7 days
          (routers/producer_staff.py INVITE_TTL). The next morning its owner
          gets one email that names the addresses, so she can send it again.
Touches:  reads producer_staff; queues emails through email_outbox. No column
          is written.
Does NOT: delete or renew an invite. Does NOT hold the schedule
          (app/startup.py).
Related:  services/document_expiry_email.py (the same daily shape: rest days,
          one run a day, days that were missed), services/change_notices.py.
History:  MEH-4467 (creation, 30/12/2026).
"""

import logging
from collections import defaultdict
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.models.models import Producer
from app.models.producer_staff import ProducerStaff
from app.models.utc_datetime import as_utc
from app.services.business_owner import verified_owner
from app.services.change_notices import letter, ltr, site_link
from app.services.document_expiry_email import catch_up_since
from app.services.email_outbox import enqueue_email
from app.services.hebrew_calendar import is_rest_day
from app.services.job_heartbeat import (
    STAFF_INVITE_EXPIRY_CRON,
    STAFF_INVITE_EXPIRY_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.services.rescue_reminders import (
    _already_ran,  # noqa: PLC2701 — one run per kind per Israel day
)
from app.utils.clock import ISRAEL_TZ, israel_day_start, utc_now

logger = logging.getLogger(__name__)

KIND = "staff_invite_expired"
SEND_HOUR = 9


def build_expired_email(addresses: list[str]) -> tuple[str, str]:
    team = site_link("/producer/dashboard/tools#staff")
    if len(addresses) == 1:
        subject = "ההזמנה לצוות לא אושרה בזמן"
        text = (
            f"הזמנתם את {ltr(addresses[0])} לטפל בהזמנות שלכם. "
            "ההזמנה לא אושרה בתוך 7 ימים, והקישור שבה כבר לא עובד."
        )
    else:
        subject = "הזמנות לצוות לא אושרו בזמן"
        text = (
            "אלה שהזמנתם לטפל בהזמנות שלכם לא אישרו בתוך 7 ימים, "
            "והקישורים ששלחנו כבר לא עובדים:\n" + "\n".join(map(ltr, addresses))
        )
    return subject, letter(f"{text}\n\nלשליחה מחדש: {team}")


def send_expired_invites(db: Session, now: datetime | None = None) -> int:
    """Queue today's emails, one per business. Returns how many were queued."""
    local = as_utc(now or utc_now()).astimezone(ISRAEL_TZ)
    today = local.date()
    if local.hour != SEND_HOUR or is_rest_day(today):
        return 0
    if _already_ran(db, KIND, today):
        db.rollback()
        return 0
    # The run of a day covers the invites that lapsed before that day began.
    since = catch_up_since(db, today, KIND)
    lapsed: dict[Any, list[str]] = defaultdict(list)
    for producer_id, email in (
        db.query(ProducerStaff.producer_id, ProducerStaff.invited_email)
        .filter(
            ProducerStaff.status == "pending",
            ProducerStaff.expires_at >= as_utc(israel_day_start(since)),
            ProducerStaff.expires_at < as_utc(israel_day_start(today)),
        )
        .order_by(ProducerStaff.created_at)
    ):
        lapsed[producer_id].append(str(email))
    queued = 0
    for producer_id, addresses in lapsed.items():
        producer: Any = db.get(Producer, producer_id)
        owner = verified_owner(db, producer_id)
        if producer is None or owner is None:
            continue
        subject, body = build_expired_email(addresses)
        enqueue_email(
            db,
            KIND,
            str(owner.email),
            subject,
            body,
            test_cause=bool(owner.is_test or producer.is_test),
        )
        queued += 1
    db.commit()
    logger.info("[STAFF-INVITE-EXPIRY] queued %d email(s) for %s", queued, today)
    return queued


# REUSES: app/services/document_expiry_email.py — heartbeat + register here.
@heartbeat(
    "staff-invite-expiry-daily",
    cron_monitor_config(STAFF_INVITE_EXPIRY_CRON, timezone=STAFF_INVITE_EXPIRY_TZ),
)
def run_staff_invite_expiry_job() -> None:
    """MEH-4467: tell the owner that an invite to her staff lapsed unanswered."""
    from app.database import SessionLocal
    from app.sentry import capture_background_exception

    db = SessionLocal()
    try:
        send_expired_invites(db)
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="staff_invite_expiry")
        logger.error("[STAFF-INVITE-EXPIRY] run crashed", exc_info=True)
    finally:
        db.close()


def register_staff_invite_expiry(scheduler: Any) -> None:
    """Daily at 09:30 Israel. A fire past the hour sends nothing."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_staff_invite_expiry_job,
        CronTrigger.from_crontab(
            STAFF_INVITE_EXPIRY_CRON, timezone=STAFF_INVITE_EXPIRY_TZ
        ),
        id="meh_4467_staff_invite_expiry_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=25 * 60,
    )
