"""MEH-3302 (D14 part ב): verify a USER's phone before WhatsApp alerts go to it.

Purpose:  the send / confirm logic behind POST /users/me/verify-phone and
          /verify-phone/confirm, plus the two state changes the decision
          names: a phone change clears verification and expires pending
          codes; «הסר» clears WhatsApp consent.
Hardening (decision (e), 14/11):
  * a code is bound to the CANONICAL phone it was sent to — a later phone
    change cannot be verified with it;
  * 5 wrong guesses kill a token;
  * 3 sends per user per day and 3 per phone per day (across accounts, so
    nobody can spam a number by typing it into several accounts);
  * no code to a number whose latest WhatsApp message to us was «הסר».
«הסר» itself is handled in whatsapp_webhook._maybe_process_optout.
Does NOT: send alerts (routers/alerts.py fire_alerts reads `can_get_whatsapp`).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import cast
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.market import MARKET  # MEH-4444: the calling code is the market's
from app.models import InboundMessage, User, UserPhoneOtpToken
from app.services import one_time_secret
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

CODE_TTL = timedelta(minutes=10)
MAX_ATTEMPTS = 5
SENDS_PER_USER_PER_DAY = 3
SENDS_PER_PHONE_PER_DAY = 3
# Same words the webhook honours (whatsapp_webhook._OPTOUT_KEYWORDS).
OPTOUT_KEYWORDS = frozenset({"הסר", "הסרה", "עצור", "stop", "unsubscribe"})


@dataclass(frozen=True)
class SendDecision:
    """What `prepare_send` decided. `code` is set only when a code must go out."""

    outcome: str  # "send" | "already_verified" | "no_phone" | "capped" | "opted_out"
    code: str | None = None
    phone: str | None = None


def is_verified(user: User) -> bool:
    """True when the user's CURRENT phone carries a verification stamp."""
    return bool(user.phone and user.phone_verified_at is not None)


def can_get_whatsapp(user: User) -> bool:
    """The fire_alerts gate: a verified phone AND standing consent."""
    return is_verified(user) and user.whatsapp_consent_at is not None


def is_optout_word(body: object) -> bool:
    """True when a whole WhatsApp message is one of the opt-out words. The
    nightly purge (retention_messages.py) asks the same question before it
    deletes a phone's latest message."""
    return str(body or "").strip().lower() in OPTOUT_KEYWORDS


# How the webhook stores a tap on a button of one of our messages. A tap is not
# a word from the person: it never cancels an earlier «הסר» (MEH-4467).
TAP_BODY = "[button]"


def is_opted_out(db: Session, canonical: str) -> bool:
    """True when the latest message from `canonical` is an opt-out word (MEH-3640:
    also read by the WhatsApp send layer before every template)."""
    latest = (
        db.query(InboundMessage)
        .filter(InboundMessage.from_phone == canonical, InboundMessage.body != TAP_BODY)
        .order_by(InboundMessage.received_at.desc())
        .first()
    )
    if latest is None:
        return False
    return is_optout_word(latest.body)


def prepare_send(
    db: Session, user: User, *, fixed_code: str | None = None
) -> SendDecision:
    """Decide whether to send a code and, if so, store the token.

    The caller sends the WhatsApp message (and commits nothing else). Tokens
    count toward the daily caps the moment they are stored, sent or not, so a
    failing provider cannot be used to retry past the cap.
    """
    canonical = canonical_il_msisdn(cast(str, user.phone)) if user.phone else None
    if canonical is None:
        return SendDecision("no_phone")
    # A verified phone whose consent «הסר» cleared is NOT done: a new code is
    # how she says yes again, so the gate is can_get_whatsapp, not is_verified.
    if can_get_whatsapp(user):
        return SendDecision("already_verified")

    since = utc_now() - timedelta(days=1)
    by_user = (
        db.query(UserPhoneOtpToken)
        .filter(
            UserPhoneOtpToken.user_id == user.id,
            UserPhoneOtpToken.created_at > since,
        )
        .count()
    )
    by_phone = (
        db.query(UserPhoneOtpToken)
        .filter(
            UserPhoneOtpToken.phone == canonical,
            UserPhoneOtpToken.created_at > since,
        )
        .count()
    )
    if by_user >= SENDS_PER_USER_PER_DAY or by_phone >= SENDS_PER_PHONE_PER_DAY:
        return SendDecision("capped")
    # After the caps, so a capped opted-out number answers 429 like any other
    # capped number and the order does not reveal the «הסר».
    if is_opted_out(db, canonical):
        return SendDecision("opted_out")

    code = one_time_secret.new_otp_code(fixed_code)
    # One live code per user: earlier unused ones die.
    db.query(UserPhoneOtpToken).filter(
        UserPhoneOtpToken.user_id == user.id,
        UserPhoneOtpToken.used.is_(False),
    ).update({"used": True})
    db.add(
        UserPhoneOtpToken(
            user_id=user.id,
            phone=canonical,
            # Only the HMAC is stored; the code goes out on WhatsApp.
            code_hash=one_time_secret.code_hash(canonical, code),
            expires_at=utc_now() + CODE_TTL,
        )
    )
    db.commit()
    return SendDecision("send", code=code, phone=canonical)


def confirm(db: Session, user: User, code: str) -> bool:
    """Check a code. True = verified now (or already). Commits either way.

    The live token is the newest unused, unexpired one bound to the current
    canonical phone. A wrong guess increments `attempts`; the 5th kills it.
    The claim is a conditional UPDATE so two parallel confirms cannot both win
    (same reasoning as producer_me_review.confirm_phone_otp, MEH-1820).
    """
    if can_get_whatsapp(user):
        return True
    canonical = canonical_il_msisdn(cast(str, user.phone)) if user.phone else None
    if canonical is None:
        return False
    now = utc_now()
    token = (
        db.query(UserPhoneOtpToken)
        .filter(
            UserPhoneOtpToken.user_id == user.id,
            UserPhoneOtpToken.phone == canonical,
            UserPhoneOtpToken.used.is_(False),
            UserPhoneOtpToken.expires_at > now,
        )
        .order_by(UserPhoneOtpToken.created_at.desc())
        # Row lock: parallel wrong guesses queue here, so each one reads the
        # count the previous one wrote and the 5-guess limit holds.
        .with_for_update()
        .first()
    )
    if token is None:
        return False
    if not one_time_secret.code_matches(
        token.code_hash,  # type: ignore[arg-type]
        canonical,
        code,
    ):
        token.attempts = int(token.attempts or 0) + 1  # type: ignore[assignment]
        if token.attempts >= MAX_ATTEMPTS:
            token.used = True  # type: ignore[assignment]
        db.commit()
        return False
    claimed = (
        db.query(UserPhoneOtpToken)
        .filter(
            UserPhoneOtpToken.id == token.id,
            UserPhoneOtpToken.used.is_(False),
        )
        .update({"used": True})
    )
    if not claimed:
        db.rollback()
        return False
    stamp = datetime.now(timezone.utc)
    user.phone_verified_at = stamp  # type: ignore[assignment]
    # Verifying is the explicit «yes, send me WhatsApp» (string 13 says so).
    user.whatsapp_consent_at = stamp  # type: ignore[assignment]
    db.commit()
    return True


def keep_order_proved_phone(user: User, proved: str) -> None:
    """A signed-in buyer proved `proved` (canonical) with an order's WhatsApp
    code: the same proof `confirm` takes. Her account keeps it, verified, so
    the next order sheet fills it in and asks no code (Wolt, Shop Pay).

    Only an empty account phone, or the same number not yet verified, is
    filled; another number on her account is hers to change in her profile.
    WhatsApp alert consent is NOT set: an order is not a yes to alerts.
    Caller commits (it is mid-order)."""
    if user.phone:
        if canonical_il_msisdn(str(user.phone)) != proved or is_verified(user):
            return
    else:
        # The local form the profile field shows (972501234567 → 0501234567).
        cc = MARKET.phone_country_code
        local = "0" + proved[len(cc) :] if proved.startswith(cc) else proved
        user.phone = local  # type: ignore[assignment]
    user.phone_verified_at = datetime.now(timezone.utc)  # type: ignore[assignment]


def on_phone_changed(db: Session, user: User) -> None:
    """A new phone is unverified, and codes sent to the old one die.

    Caller commits (it is mid-PATCH)."""
    user.phone_verified_at = None  # type: ignore[assignment]
    db.query(UserPhoneOtpToken).filter(
        UserPhoneOtpToken.user_id == user.id,
        UserPhoneOtpToken.used.is_(False),
    ).update({"used": True})


__all__ = [
    "CODE_TTL",
    "MAX_ATTEMPTS",
    "SendDecision",
    "can_get_whatsapp",
    "confirm",
    "is_verified",
    "keep_order_proved_phone",
    "on_phone_changed",
    "prepare_send",
]
