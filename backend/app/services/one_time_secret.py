"""
Module:   one_time_secret
Purpose:  The one way the site mints, stores and checks a one-time secret:
          a link token sent by email, or a six-digit code sent to a phone.
          Only a hash reaches the database, so reading a table or a backup
          gives nobody a live link or code.
Touches:  nothing (pure functions; reads settings.secret_key).
Does NOT: rate-limit, count wrong tries or send anything. Each caller keeps
          its own table, limits and channel; this module only decides how
          the secret is made and what form of it is stored.
Related:  routers/auth.py (reset_token, email_verify_token),
          routers/producer_me_review.py (phone_otp_tokens),
          services/user_phone_verify.py (user_phone_otp_tokens),
          services/product_order_phone.py (product_order_phone_codes),
          routers/producer_owner_invite.py (owner invite token and code),
          tests/test_one_time_secrets.py (the guard over every secret column)
History:  one-time-secrets card (deferred, Linear limit, 03/12/2026):
          two OTP tables and two user tokens were stored in plaintext.
"""

import hashlib
import hmac
import secrets
from datetime import timedelta

from app.config import settings

CODE_DIGITS = 6
# How long a code sent to a phone from the site lives: her own number and the
# business's number share one card (PhoneVerifyCard.jsx), so one number.
PHONE_CODE_TTL = timedelta(minutes=10)


def token_hash(raw: str) -> str:
    """sha256 hex of a long random token, the only form that is stored.

    Plain sha256, not HMAC or a slow hash: a 256-bit random token has
    nothing to brute-force, and the lookup is an equality on the column.
    The same hash can be computed in SQL (the migration that hashed the
    tokens already stored relies on that).
    """
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def new_token() -> tuple[str, str]:
    """(raw, stored): the raw token goes in the link, the hash in the row."""
    raw = secrets.token_urlsafe(32)
    return raw, token_hash(raw)


def new_otp_code(fixed: str | None = None) -> str:
    """Six random digits, or the staging test-number code (MEH-2231)."""
    if fixed:
        return fixed
    return f"{secrets.randbelow(10**CODE_DIGITS):0{CODE_DIGITS}d}"


def code_hash(subject: str, code: str) -> str:
    """HMAC-SHA256(server secret, subject:code) for a short code.

    A six-digit code has a million values, so a plain hash of it is read
    back from a dump in a second. The server secret stops that, and the
    subject (the phone the code was sent to) makes a code for one phone
    worth nothing on another.
    """
    return hmac.new(
        settings.secret_key.encode(), f"{subject}:{code}".encode(), hashlib.sha256
    ).hexdigest()


def code_matches(stored: str | None, subject: str, code: str) -> bool:
    """Constant-time check of a typed code against the stored hash."""
    if not stored:
        return False
    return hmac.compare_digest(str(stored), code_hash(subject, code))
