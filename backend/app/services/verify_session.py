"""
Module:   verify_session
Purpose:  Build the reply of POST /auth/verify-email: the Hebrew ack, plus a
          session when the link is opened in the browser that registered.
          Also owns the "signup marker" cookie that proves that.
Touches:  Response cookies (signup marker; refresh token + fingerprint
          through the two setters the caller passes in). DB: only
          `reset_link_proves_address` (users.email_verified, by a reset link).
Does NOT: consume the verification token or flip email_verified for it —
          routers/auth.py `verify_email` does both, before asking for a session.
Related:  backend/app/routers/auth.py `_set_refresh_cookie`,
          `_set_fingerprint_cookie`, `login` (same session shape).
History:  MEH-3087 (creation); MEH-4467 (a reset link proves the address).
"""

import hashlib
import hmac
import secrets
from collections.abc import Callable
from typing import cast
from uuid import UUID

from fastapi import Request, Response
from sqlalchemy.orm import Session

from app.auth import (
    create_access_token,
    generate_fingerprint,
    hash_fingerprint,
    read_refresh_cookie,
)
from app.config import settings
from app.models import User
from app.logging_config import log_session_opened
from app.services.staff_membership import end_staff_membership

VERIFIED_DETAIL = "המייל אומת בהצלחה"
SIGNUP_MARKER = "__Secure-SignupMarker"
# LEGACY(2027-02-28, MEH-4467): the name before the `__Secure-` prefix. The
# marker lives 24 hours, so only a sign-up from the day of the release has it.
LEGACY_SIGNUP_MARKER = "signup_marker"
_MARKER_MAX_AGE = 24 * 3600  # the verify token's own lifetime


def _marker_value(verify_token: str) -> str:
    """HMAC of the emailed token. Useless without the token; reveals nothing
    about it. Stateless on purpose — no column, no migration."""
    return hmac.new(
        settings.secret_key.encode(),
        b"signup-marker:" + verify_token.encode(),
        hashlib.sha256,
    ).hexdigest()


def set_signup_marker(response: Response, verify_token: str | None) -> None:
    """Mark the browser that registered, on EVERY register reply.

    `verify_token` is None on the email-already-registered branch: the cookie
    is then the HMAC of a throwaway token — same name, same attributes, same
    length — so the reply still cannot tell a new email from a taken one.
    DO NOT skip the cookie on that branch; that would be the tell.
    """
    response.set_cookie(
        key=SIGNUP_MARKER,
        value=_marker_value(verify_token or secrets.token_urlsafe(32)),
        max_age=_MARKER_MAX_AGE,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/api/auth",
    )


def _same_browser(request: Request, verify_token: str) -> bool:
    marker = (
        request.cookies.get(SIGNUP_MARKER)
        or request.cookies.get(LEGACY_SIGNUP_MARKER)
        or ""
    )
    # Bytes, not str: compare_digest raises on a non-ASCII str, and by now
    # the token is consumed — a junk cookie must read as "no match", not 500.
    return hmac.compare_digest(
        marker.encode("utf-8", "ignore"), _marker_value(verify_token).encode()
    )


def verify_email_session(
    request: Request,
    response: Response,
    user: User,
    verify_token: str,
    cookie_setters: tuple[
        Callable[[Response, User], UUID], Callable[[Response, str], None]
    ],
) -> dict[str, str]:
    """Ack for a freshly verified user, plus a session when it is safe to give one.

    A session is issued only when ALL hold (MEH-3087):
      * the link is opened in the browser that registered (signup marker).
        Without this, someone who registers another person's email with a
        password of their own would keep access to the account that person
        is then signed in to — the old "verify, then log in" flow forced
        the real owner through a password she knows.
      * the user is not blocked — /auth/login refuses them with 403.
      * the browser carries no session already — never swap one user's
        cookies for another's.
    Everyone else gets the ack only, and logs in as before.
    """
    response.headers["Cache-Control"] = "no-store"
    if (
        getattr(user, "is_blocked", False)
        or read_refresh_cookie(request)
        or not _same_browser(request, verify_token)
    ):
        return {"detail": VERIFIED_DETAIL}
    # The two setters are passed in: they live in routers/auth.py, which
    # imports this module, so importing them here would be a cycle.
    # REUSES: backend/app/routers/users_me.py:171 — the same session shape.
    set_refresh_cookie, set_fingerprint_cookie = cookie_setters
    fingerprint = generate_fingerprint()
    session_id = set_refresh_cookie(response, user)
    set_fingerprint_cookie(response, fingerprint)
    log_session_opened(user.id, user.role)
    response.delete_cookie(
        SIGNUP_MARKER, path="/api/auth", httponly=True, secure=True, samesite="lax"
    )
    return {
        "detail": VERIFIED_DETAIL,
        "access_token": create_access_token(
            # The models are untyped Column[...] to mypy; the values are plain.
            cast(UUID, user.id),
            cast(int, user.token_version),
            fingerprint_hash=hash_fingerprint(fingerprint),
            session_id=session_id,
        ),
        "token_type": "bearer",
    }


def reset_link_proves_address(db: Session, user: User, token_hash: str) -> None:
    """MEH-4467 (Sapir 30/12/2026): only the inbox had this link, so it proves
    the address as the verification link does; she is not asked to open a
    second email. Caller commits.

    DO NOT set `user.email_verified` instead: the row was read before the
    awaits above, and an email changed since would be marked verified
    unproven. The condition is judged on the committed row, under its lock."""
    proved = (
        db.query(User)
        .filter(
            User.id == user.id,
            User.email == user.email,
            User.reset_token == token_hash,
            User.email_verified.is_(False),
        )
        .update(
            {
                User.email_verified: True,
                User.email_verify_token: None,
                User.email_verify_expires: None,
            },
            synchronize_session=False,
        )
    )
    if proved and user.producer_id:
        # As after the verification link (MEH-4138).
        end_staff_membership(db, None, str(user.email))
