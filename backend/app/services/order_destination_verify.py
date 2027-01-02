"""
Module:   order_destination_verify
Purpose:  The person on a destination an owner added confirms it before any
          order reaches it (ADR-045 §2): on WhatsApp by sending us a code, by
          email by opening a link and pressing confirm.
Touches:  producer_order_destinations.verify_hash / verify_expires_at /
          verified_at.
Does NOT: send the first WhatsApp message. The screen shows the owner a code
          and a wa.me link to our number; the person sends it from the very
          number that was added, so Mehamakor never messages a number nobody
          confirmed, and that inbound message is the opt-in Meta asks for.
          Does NOT decide who may add a destination (the routers do).
Related:  services/one_time_secret.py (code / token hashing) ·
          routers/whatsapp_webhook.py (calls match_inbound) ·
          routers/producer_me_order_destinations.py · ADR-045 §2
History:  MEH-4432 (creation)
"""

import logging
import re
from typing import cast
from dataclasses import dataclass
from datetime import datetime, timedelta
from urllib.parse import quote

from sqlalchemy.orm import Query, Session

from app.config import settings
from app.models import Producer
from app.models.order_destinations import ProducerOrderDestination
from app.services import email as email_service
from app.services import one_time_secret, whatsapp
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

CODE_TTL = timedelta(hours=48)
EMAIL_TTL = timedelta(days=7)
# An email goes to an address the owner typed: at most one every 10 minutes
# per destination, so a resend button cannot be used to flood an inbox.
EMAIL_COOLDOWN = timedelta(minutes=10)
VERIFY_PATH = "/order-destinations/verify"
_CODE = re.compile(r"(?<!\d)(\d{6})(?!\d)")

# Copy: pending Sapir's word-for-word OK (rule 22), listed in the PR body.
CODE_TEXT = "קוד אישור לקבלת הזמנות ממהמקור: {code}"
#: The code and nothing else. Read by Python and by Postgres (`~`).
CODE_ALONE = rf"^\s*({CODE_TEXT.split('{')[0]})?\d{{6}}\s*$"
# The person who confirms is often not the owner who typed the address, so they
# are told what is kept about them (Privacy Protection Law s.11; MEH-4467).
PRIVACY_LINE = (
    "מהמקור שומרת את הכתובת הזאת, את שם הנמען, אם בית העסק הוסיף אותו, "
    "ורישום של ההזמנות שנשלחו אליה. "
    "מדיניות הפרטיות: {privacy_url}"
)
PRIVACY_LINE_PHONE = (
    "מהמקור שומרת את המספר הזה, את שם הנמען, אם בית העסק הוסיף אותו, "
    "ורישום של ההזמנות שנשלחו אליו. "
    "מדיניות הפרטיות: {privacy_url}"
)
CONFIRMED_TEXT = (
    "האישור התקבל. מעכשיו הזמנות של {business_name} יגיעו גם לכאן. "
    "כדי להפסיק לקבל אותן, כתבו הסר.\n\n" + PRIVACY_LINE_PHONE
)
EMAIL_SUBJECT = "אישור קבלת הזמנות של {business_name}"
EMAIL_BODY = (
    "בית העסק {business_name} ביקש שהזמנות חדשות מהאתר מהמקור יגיעו גם לכתובת הזאת.\n\n"
    'כדי לאשר, היכנסו לקישור ולחצו "מאשרים":\n{url}\n\n'
    "לא מטפלים בהזמנות של {business_name}? אפשר להתעלם מהמייל, ולא יגיעו אליכם הזמנות.\n\n"
    + PRIVACY_LINE
)


@dataclass(frozen=True)
class Started:
    """What the owner's screen shows. For WhatsApp, the code and the link the
    person opens; for email, nothing (the email went out) unless it waited."""

    code: str | None = None
    link: str | None = None
    email_sent: bool = False


def privacy_url() -> str:
    return f"{settings.frontend_url.rstrip('/')}/privacy"


def wa_link(code: str) -> str | None:
    number = whatsapp.display_number()
    if number is None:
        return None
    return f"https://wa.me/{number}?text={quote(CODE_TEXT.format(code=code))}"


def start(
    db: Session, producer: Producer, dest: ProducerOrderDestination, now: datetime
) -> Started:
    """Issue a fresh code or link (the last one dies); commits."""
    if str(dest.channel) == "whatsapp":
        code = one_time_secret.new_otp_code()
        dest.verify_hash = one_time_secret.code_hash(  # type: ignore[assignment]
            _code_subject(dest, str(dest.address)), code
        )
        dest.verify_expires_at = now + CODE_TTL  # type: ignore[assignment]
        db.commit()
        return Started(code=code, link=wa_link(code))
    issued = dest.verify_expires_at
    if issued is not None and issued - EMAIL_TTL + EMAIL_COOLDOWN > now:
        return Started()
    raw, stored = one_time_secret.new_token()
    url = f"{settings.frontend_url.rstrip('/')}{VERIFY_PATH}?token={raw}"
    outcome = email_service.send_email_result(
        str(dest.address),
        EMAIL_SUBJECT.format(business_name=producer.name),
        EMAIL_BODY.format(
            business_name=producer.name, url=url, privacy_url=privacy_url()
        ),
        test_cause=bool(producer.is_test),
        kind="order_destination_verify",
    )
    # Only a link that left starts the cooldown: a failed or unconfigured
    # send keeps the old link (if any) and lets the owner try again.
    if outcome not in ("sent", "skipped_test"):
        log.warning("[ORDER-DESTINATIONS] verify email not sent: %s", outcome)
        return Started()
    dest.verify_hash = stored  # type: ignore[assignment]
    dest.verify_expires_at = now + EMAIL_TTL  # type: ignore[assignment]
    db.commit()
    return Started(email_sent=True)


def _code_subject(dest: ProducerOrderDestination, address: str) -> str:
    # The code is bound to this destination row AND the number: two
    # businesses that add the same number never share a code.
    return f"{dest.id}:{address}"


def _confirm(db: Session, dest: ProducerOrderDestination, now: datetime) -> None:
    dest.verified_at = now  # type: ignore[assignment]
    dest.verify_hash = None  # type: ignore[assignment]
    dest.verify_expires_at = None  # type: ignore[assignment]
    db.commit()
    log.info("[ORDER-DESTINATIONS] verified destination_id=%s", dest.id)


def _pending(
    db: Session, channel: str, now: datetime
) -> "Query[ProducerOrderDestination]":
    return db.query(ProducerOrderDestination).filter(
        ProducerOrderDestination.channel == channel,
        ProducerOrderDestination.verified_at.is_(None),
        ProducerOrderDestination.removed_at.is_(None),
        ProducerOrderDestination.verify_hash.isnot(None),
        ProducerOrderDestination.verify_expires_at > now,
    )


def confirm_email(db: Session, raw_token: str) -> bool:
    """True when the token names a waiting email destination; confirms it.
    A used, expired or unknown token is False. Commits."""
    now = utc_now()
    dest = (
        _pending(db, "email", now)
        .filter(
            ProducerOrderDestination.verify_hash
            == one_time_secret.token_hash(raw_token)
        )
        .first()
    )
    if dest is None:
        return False
    _confirm(db, dest, now)
    return True


def match_inbound(db: Session, from_phone: str, body: str) -> bool:
    """An inbound WhatsApp message: confirm every waiting destination on this
    very number whose code the message carries. The code is bound to the
    number it was issued for, so the same digits from another phone do
    nothing. Commits; True when something was confirmed."""
    codes = _CODE.findall(body or "")
    if not codes:
        return False
    now = utc_now()
    waiting = (
        _pending(db, "whatsapp", now)
        .filter(ProducerOrderDestination.address == from_phone)
        .all()
    )
    confirmed = [
        dest
        for dest in waiting
        if any(
            one_time_secret.code_matches(
                cast("str | None", dest.verify_hash),
                _code_subject(dest, from_phone),
                code,
            )
            for code in codes
        )
    ]
    for dest in confirmed:
        _confirm(db, dest, now)
    # Sends only after every row is saved, so a send error loses no confirm.
    for dest in confirmed:
        producer = db.get(Producer, dest.producer_id)
        if producer is not None:
            # Inside the 24-hour window the person just opened: free text.
            whatsapp.send_text(
                f"+{from_phone}",
                CONFIRMED_TEXT.format(
                    business_name=producer.name, privacy_url=privacy_url()
                ),
                test_cause=bool(producer.is_test),
            )
    return bool(confirmed)
