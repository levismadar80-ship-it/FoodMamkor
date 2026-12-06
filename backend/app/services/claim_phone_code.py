"""
Module:   claim_phone_code
Purpose:  The WhatsApp code that proves a /v/ preview-link holder has the
          business's phone before the draft is handed over (MEH-4370, Sapir
          06/12/2026: «כמו גוגל ו-Yelp»). Issue one, and spend one.
Touches:  phone_otp_tokens (INSERT, UPDATE used/attempts), producers
          (phone_verified on a spent code), WhatsApp (OtpCodeV1 template).
Does NOT: decide whether the link may claim (routers/producer_claim.py does),
          or serve the owner's dashboard verification (routers/
          producer_me_review.py send_phone_otp / confirm_phone_otp, whose
          token rows and send path this shares on purpose: a code proven here
          also marks the phone verified there).
Related:  backend/app/routers/producer_me_review.py:146 (send) and :195
          (confirm) — the shape copied here.
History:  MEH-4370 (creation).
"""

from datetime import timedelta

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.models import PhoneOtpToken
from app.routers.producer_me_review import (
    OTP_MAX_ATTEMPTS,
    _otp_test_code_for,
    _send_whatsapp_otp,
)
from app.services import one_time_secret
from app.utils.clock import utc_now

CODE_TTL = timedelta(minutes=10)


def phone_hint(phone: str | None) -> str | None:
    """The last three digits of the phone, or None. Never the whole number:
    the preview answers whoever holds the link."""
    digits = "".join(ch for ch in (phone or "") if ch.isdigit())
    return digits[-3:] if len(digits) >= 3 else None


# REUSES: backend/app/routers/producer_me_review.py:146 send_phone_otp — the
# same token row, the same test-number bypass, the same template send.
def issue_claim_code(db: Session, producer: Producer, *, test_cause: bool) -> None:
    """Expire the draft's unused codes, store a new one (its HMAC only) and
    send it to the phone on the draft. Commits. A failed send where WhatsApp
    is configured raises 503 (from _send_whatsapp_otp); the row stays."""
    phone = str(producer.phone)
    test_code = _otp_test_code_for(phone)
    code = one_time_secret.new_otp_code(test_code)
    db.query(PhoneOtpToken).filter(
        PhoneOtpToken.producer_id == producer.id,
        PhoneOtpToken.used.is_(False),
    ).update({"used": True})
    db.add(
        PhoneOtpToken(
            producer_id=producer.id,
            phone=phone,
            code_hash=one_time_secret.code_hash(phone, code),
            expires_at=utc_now() + CODE_TTL,
        )
    )
    db.commit()
    if test_code is None:
        _send_whatsapp_otp(phone, code, test_cause=test_cause)


# REUSES: backend/app/routers/producer_me_review.py:195 confirm_phone_otp — the
# locked read, the attempt cap and the conditional claim. The caller already
# holds the producer row FOR UPDATE.
def spend_claim_code(db: Session, producer: Producer, code: str) -> bool:
    """True when `code` matches the newest live code sent to the draft's
    current phone; that code is then used up. A wrong code counts one attempt
    and is committed, so the cap holds across requests."""
    token = (
        db.query(PhoneOtpToken)
        .filter(
            PhoneOtpToken.producer_id == producer.id,
            PhoneOtpToken.used.is_(False),
            PhoneOtpToken.expires_at > utc_now(),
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
