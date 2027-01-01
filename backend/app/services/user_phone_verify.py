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
One number, one account (Sapir's card, 30/12/2026): the last account that proved
a number with a code holds it, and any other account loses its mark, since a
number can pass to another person (_take_from_others).
«הסר» itself is handled in whatsapp_webhook._maybe_process_optout.
Does NOT: send alerts (routers/alerts.py fire_alerts reads `can_get_whatsapp`).
"""

from __future__ import annotations

import logging
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, cast
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, text
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.market import MARKET  # MEH-4444: the calling code is the market's
from app.models import InboundMessage, User, UserPhoneOtpToken
from app.services import one_time_secret
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

log = logging.getLogger(__name__)

CODE_TTL = one_time_secret.PHONE_CODE_TTL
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


def account_phone_verified(user: User | None, phone: str | None) -> bool:
    """True when `user` is logged in, her account phone is verified
    (MEH-3301 `phone_verified_at`), and it is the same number as `phone`
    once both are in canonical form. A phone change clears the timestamp, so
    an old verification never covers a new number. None, a number that is not
    a mobile, is nobody's."""
    if user is None or phone is None or not is_verified(user):
        return False
    return canonical_il_msisdn(str(user.phone)) == phone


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
    return bool(opted_out_phones(db, [canonical]))


def opted_out_phones(db: Session, phones: Iterable[str]) -> set[str]:
    """Which of these numbers opted out (is_opted_out), in one query."""
    latest = (
        db.query(InboundMessage.from_phone, InboundMessage.body)
        .filter(
            InboundMessage.from_phone.in_(set(phones)), InboundMessage.body != TAP_BODY
        )
        .order_by(InboundMessage.from_phone, InboundMessage.received_at.desc())
        .distinct(InboundMessage.from_phone)
    )
    return {str(phone) for phone, body in latest if is_optout_word(body)}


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
    _take_from_others(db, user, canonical)
    stamp = datetime.now(timezone.utc)
    # Verifying is the explicit «yes, send me WhatsApp» (string 13 says so).
    kept = _write_proof(
        db, user, {User.phone_verified_at: stamp, User.whatsapp_consent_at: stamp}
    )
    db.commit()
    return kept


def _write_proof(db: Session, user: User, values: dict[Any, Any]) -> bool:
    """Write what a code proved, only while the account still holds the phone
    this request read. False when the number changed meanwhile.

    DO NOT assign `user.phone_verified_at` instead (MEH-4467): it writes the
    mark without looking at the number, so a phone changed at the same moment
    would be marked verified, and that mark now claims a business."""
    written = (
        db.query(User)
        # guard-ok: the row against itself, as this request read it
        .filter(User.id == user.id, User.phone == user.phone)
        .update(values, synchronize_session=False)
    )
    db.expire(user, [column.key for column in values])
    return bool(written)


# The national number of a mobile: every way of writing it ends with these.
_NATIONAL_DIGITS = 9


def _take_from_others(db: Session, user: User, proved: str) -> None:
    """The account that just typed the code holds `proved` (canonical) now: the
    mark of any other account with the same number ends, and its next order
    or claim asks for a code (Sapir's card, 30/12/2026). Its number, its
    WhatsApp yes and its business's own mark are not touched.

    Call it BEFORE `_write_proof`: the lock makes two accounts that prove one
    number together take turns, so the second one is the one left verified.
    Caller commits."""
    db.execute(
        text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"),
        {"key": f"user-phone-proof:{proved}"},
    )
    digits = func.regexp_replace(User.phone, "[^0-9]", "", "g")
    rows = (
        db.query(User.id, User.phone)
        .filter(
            User.id != user.id,
            User.phone_verified_at.isnot(None),
            func.right(digits, _NATIONAL_DIGITS) == proved[-_NATIONAL_DIGITS:],
        )
        .all()
    )
    # `phone` has no one stored form, so the exact comparison is in Python.
    for other_id, phone in rows:
        if canonical_il_msisdn(str(phone)) != proved:
            continue
        # guard-ok: the row against itself, as read just above
        db.query(User).filter(User.id == other_id, User.phone == phone).update(
            {User.phone_verified_at: None}, synchronize_session="fetch"
        )


def keep_proved_phone(db: Session, user: User, proved: str | None) -> None:
    """A signed-in person proved `proved` (canonical) with a WhatsApp code of
    another flow: an order, her business's number in the dashboard, or claiming
    a ready page. It is the same proof `confirm` takes, so her account keeps
    it, verified, and her next order asks no code (Wolt, Shop Pay). None, a
    number that is not a mobile, keeps nothing.

    Only an empty account phone, or the same number not yet verified, is
    filled; another number on her account is hers to change in her profile.
    Either way, another account that carried `proved` verified stops: the phone
    is in this person's hands now.
    WhatsApp alert consent is NOT set: none of these is a yes to alerts.
    Caller commits (it is mid-request)."""
    if proved is None:
        return
    values: dict[Any, Any] = {User.phone_verified_at: datetime.now(timezone.utc)}
    _take_from_others(db, user, proved)
    if user.phone and canonical_il_msisdn(str(user.phone)) != proved:
        return
    # Read again under the lock: another account may have taken the number.
    db.expire(user, ["phone_verified_at"])
    if is_verified(user):
        return
    if not user.phone:
        # The local form the profile field shows (972501234567 → 0501234567).
        cc = MARKET.phone_country_code
        local = "0" + proved[len(cc) :] if proved.startswith(cc) else proved
        values[User.phone] = local
    _write_proof(db, user, values)


def on_phone_changed(db: Session, user: User) -> None:
    """A new phone is unverified, and codes sent to the old one die.

    Caller commits (it is mid-PATCH)."""
    user.phone_verified_at = None  # type: ignore[assignment]
    # Written even when it was already None here: the old number's code may have
    # been confirmed since this request read the row (MEH-4467, as the email's).
    flag_modified(user, "phone_verified_at")
    db.query(UserPhoneOtpToken).filter(
        UserPhoneOtpToken.user_id == user.id,
        UserPhoneOtpToken.used.is_(False),
    ).update({"used": True})


__all__ = [
    "CODE_TTL",
    "MAX_ATTEMPTS",
    "SendDecision",
    "account_phone_verified",
    "can_get_whatsapp",
    "confirm",
    "is_verified",
    "keep_proved_phone",
    "on_phone_changed",
    "prepare_send",
]
