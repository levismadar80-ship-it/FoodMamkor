"""
Module:   claim_phone_code
Purpose:  The WhatsApp code that proves a /v/ preview-link holder has the
          business's phone before the draft is handed over (MEH-4370, Sapir
          06/12/2026: «כמו גוגל ו-Yelp»). Issue one, and spend one.
Touches:  phone_otp_tokens (INSERT, UPDATE used/attempts), producers
          (phone_verified on a spent code), WhatsApp (OtpCodeV1 template).
Does NOT: decide who may get or spend a code: the claim page
          (routers/producer_claim.py) and the owner's dashboard check
          (routers/producer_me_review.py send_phone_otp / confirm_phone_otp)
          each do, then call issue_claim_code / spend_claim_code here, the one
          body both share since MEH-4370.
Related:  backend/app/routers/producer_me_review.py:146 (send) and :195
          (confirm) — the shape copied here.
History:  MEH-4370 (creation; the dashboard's send and confirm bodies moved
          here, unchanged).
"""

from datetime import timedelta

import structlog
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import Producer
from app.models.models import PhoneOtpToken
from app.services import one_time_secret
from app.utils.clock import utc_now

logger = structlog.get_logger(__name__)

CODE_TTL = one_time_secret.PHONE_CODE_TTL
# Per business, across every account and IP (the route's limiter is per IP),
# on the claim page and on the dashboard alike.
# Each send gives a fresh 5-try code and kills the one the owner may be
# reading, so this bounds both the guessing and the WhatsApp noise.
CODES_PER_DAY = 5
PHONE_CODE_DAILY_CAP = api_error_detail(
    "claim_phone_code_daily_cap",
    "שלחנו כבר כמה קודים לעסק הזה היום. אפשר לנסות שוב מחר, או לכתוב לנו.",
)

PHONE_CODE_WRONG = api_error_detail(
    "claim_phone_code_wrong", "קוד שגוי או שפג תוקפו. נסו שוב."
)


def phone_hint(phone: str | None) -> str | None:
    """The last three digits of the phone, or None. Never the whole number:
    the preview answers whoever holds the link."""
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    return digits[-3:] if len(digits) >= 3 else None


def codes_sent_today(db: Session, producer: Producer) -> int:
    """How many codes went to this business in the last 24 hours."""
    return (
        db.query(PhoneOtpToken)
        .filter(
            PhoneOtpToken.producer_id == producer.id,
            PhoneOtpToken.created_at > utc_now() - timedelta(days=1),
        )
        .count()
    )


# REUSES: backend/app/routers/producer_me_review.py:146 send_phone_otp — the
# same token row, the same test-number bypass, the same template send.
def issue_claim_code(db: Session, producer: Producer, *, test_cause: bool) -> bool:
    """Store a new code (its HMAC only), send it to the producer's phone and
    expire the unused ones before it. Commits. A failed send where WhatsApp
    is configured raises 503 (from _send_whatsapp_otp) and its row is
    removed, so an outage does not use up the day's codes and the code that
    did arrive still works.
    Returns True when a fixed TEST code was issued and nothing was sent; the
    caller logs that its own way. Also the dashboard's send (MEH-4370 moved
    it here so the two flows share one body, clone-ratchet)."""
    # Imported here: the router imports this module (a cycle at import time).
    from app.routers.producer_me_review import (
        _otp_test_code_for,
        _send_whatsapp_otp,
    )

    phone = str(producer.phone)
    test_code = _otp_test_code_for(phone)
    code = one_time_secret.new_otp_code(test_code)
    token = PhoneOtpToken(
        producer_id=producer.id,
        phone=phone,
        code_hash=one_time_secret.code_hash(phone, code),
        expires_at=utc_now() + CODE_TTL,
    )
    db.add(token)
    db.commit()
    if test_code is None:
        try:
            _send_whatsapp_otp(phone, code, test_cause=test_cause)
        except HTTPException:
            db.delete(token)
            db.commit()
            raise
    # Only once the new one went out.
    db.query(PhoneOtpToken).filter(
        PhoneOtpToken.producer_id == producer.id,
        PhoneOtpToken.used.is_(False),
        PhoneOtpToken.created_at < token.created_at,
    ).update({"used": True})
    db.commit()
    return test_code is not None


# REUSES: backend/app/routers/producer_me_review.py:195 confirm_phone_otp — the
# locked read, the attempt cap and the conditional claim. The caller already
# holds the producer row FOR UPDATE.
def spend_claim_code(db: Session, producer: Producer, code: str) -> bool:
    """True when `code` matches the newest live code sent to the draft's
    current phone; that code is then used up. A wrong code counts one attempt
    and is committed, so the cap holds across requests. Also the dashboard's
    confirm (producer_me_review.confirm_phone_otp, whose comment explains the
    lock and the conditional claim)."""
    from app.routers.producer_me_review import OTP_MAX_ATTEMPTS

    token = (
        db.query(PhoneOtpToken)
        .filter(
            PhoneOtpToken.producer_id == producer.id,
            PhoneOtpToken.used.is_(False),
            PhoneOtpToken.expires_at > utc_now(),
            # guard-ok: a code holds only for the text it was sent to
            PhoneOtpToken.phone == producer.phone,
        )
        .order_by(PhoneOtpToken.created_at.desc())
        .with_for_update()
        .first()
    )
    if token is None:
        return False
    live = db.query(PhoneOtpToken).filter(
        PhoneOtpToken.id == token.id, PhoneOtpToken.used.is_(False)
    )
    if not one_time_secret.code_matches(
        token.code_hash,  # type: ignore[arg-type]
        str(token.phone),
        code,
    ):
        live.update(
            {PhoneOtpToken.attempts: PhoneOtpToken.attempts + 1},
            synchronize_session=False,
        )
        live.filter(PhoneOtpToken.attempts >= OTP_MAX_ATTEMPTS).update(
            {PhoneOtpToken.used: True}, synchronize_session=False
        )
        db.commit()
        return False
    return bool(live.update({PhoneOtpToken.used: True}, synchronize_session=False))
