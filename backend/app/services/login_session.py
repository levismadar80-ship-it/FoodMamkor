# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   login_session
Purpose:  Starts a signed-in session: the login token, its two cookies, and the account as the site reads it back. Every way in ends here.
Does NOT: hold a route; routers/auth.py does.
Related:  backend/app/routers/auth.py.
History:  Moved out of routers/auth.py, unchanged, because other files use it too (MEH-4467).
"""

from uuid import UUID, uuid4

from app.auth import (
    create_access_token,
    create_refresh_token,
    generate_fingerprint,
    hash_fingerprint,
    set_refresh_cookie,
)
from app.config import settings
from app.logging_config import log_session_opened
from app.models import Producer, User
from app.schemas.producer_staff import StaffOfOut
from app.schemas.schemas import UserOut
from app.services.producer_rejection import owner_rejection_note
from app.services import email_change
from app.services.account_guards import can_manage_admins, is_super_admin
from app.services.order_access import staff_of
from app.utils.clock import utc_now
from app.utils.db_worker import run_db_worker_for_session
from fastapi import Response
from sqlalchemy.orm import Session


def _set_refresh_cookie(
    response: Response,
    user: User,
    session_id: UUID | None = None,
    auth_time: int | None = None,
) -> UUID:
    """MEH-326: attach a fresh refresh-token cookie to the outgoing response.

    Single source of truth for cookie attributes used by every endpoint
    that issues an access token (login/register/OAuth/refresh/logout-all).
    SameSite=Lax + HttpOnly + Secure + same-origin Next.js proxy means no
    separate CSRF token is needed as long as /auth/refresh is POST-only.
    Path is scoped to /api/auth so the cookie isn't sent on unrelated
    /api/* requests. No `domain` attribute — host-only is more secure.

    MEH-4467: returns the session's id, for the access token minted beside it.
    A new sign-in gets a new id; /auth/refresh passes the one it was given.
    """
    session_id = session_id or uuid4()
    set_refresh_cookie(
        response,
        create_refresh_token(
            user.id,  # type: ignore[arg-type]
            user.token_version,  # type: ignore[arg-type]
            session_id=session_id,
            auth_time=auth_time,
        ),
    )
    return session_id


def _set_fingerprint_cookie(response: Response, fingerprint: str) -> None:
    """MEH-327: attach the raw fingerprint as an HttpOnly cookie.

    The SHA-256 hash of this value is embedded in the access token as the
    `userFingerprint` claim. On every authenticated request get_current_user
    hashes the cookie value and compares it to the claim, so a stolen access
    token cannot be replayed without also stealing this HttpOnly cookie.

    Path=/ (required by the __Secure- prefix, RFC 6265bis) so the browser
    sends it on all /api/* requests, not only /api/auth.
    max_age matches the refresh cookie so the fingerprint outlives any access
    token, avoiding the timing edge-case where a valid 15-min access token
    arrives with an already-expired fingerprint cookie.
    SameSite=Lax matches _set_refresh_cookie — see its docstring for rationale.
    """
    response.set_cookie(
        key="__Secure-Fgp",
        value=fingerprint,
        max_age=settings.refresh_token_expire_days * 24 * 3600,
        httponly=True,
        secure=True,
        samesite="lax",
        path="/",
    )


def issue_session(
    response: Response,
    user: User,
    session_id: UUID | None = None,
    auth_time: int | None = None,
) -> str:
    """Open a sign-in session on this response: both cookies are set, and the
    access token that belongs with them is returned for the body (MEH-4467).

    /auth/refresh passes the id of the session it continues and when it began
    (`auth_time`, MEH-4865); every sign-in leaves both out and gets new ones.
    A session opened without a new proof passes `signed_in_at(request)`.
    """
    if auth_time is None:
        auth_time = int(utc_now().timestamp())
    fp = generate_fingerprint()
    sid = _set_refresh_cookie(response, user, session_id, auth_time)
    _set_fingerprint_cookie(response, fp)
    if session_id is None:
        log_session_opened(user.id, user.role)
    return create_access_token(
        user.id,  # type: ignore[arg-type]
        user.token_version,  # type: ignore[arg-type]
        fingerprint_hash=hash_fingerprint(fp),
        session_id=sid,
        auth_time=auth_time,
    )


# MEH-328: OWASP-strict anti-enumeration response. Identical body bytes
# across (new email / existing password user / existing OAuth user); the
# legitimate owner finds out via send_duplicate_attempt_email. No
# access_token — caller must verify via email then POST /auth/login.
_REGISTER_ACK_DETAIL = (
    "אם המייל פנוי, שלחנו אליו הודעת אימות. כדאי לבדוק את תיבת הדואר."
)


def me_out(db: Session, user: User) -> UserOut:
    """The signed-in user as the site keeps them. PATCH /users/me answers with
    the same object: the client replaces its user with it, so a field filled
    only here vanished after every save (Refs MEH-4467)."""
    out = UserOut.model_validate(user)
    out.pending_email = email_change.waiting_address(user)
    # MEH-3248: /settings explains instead of offering a delete button.
    out.is_super_admin = is_super_admin(user)
    out.can_manage_admins = can_manage_admins(user)  # Refs MEH-4467
    # MEH-3526: order staff of a business (read per request, never in the JWT).
    staff = None if user.producer_id else staff_of(db, user)
    out.staff_of = StaffOfOut(**staff) if staff else None
    if user.producer_id:
        producer = db.query(Producer).filter(Producer.id == user.producer_id).first()
        if producer:
            out.producer_status = producer.status  # type: ignore[assignment]
            out.producer_kind = producer.kind  # type: ignore[assignment]  # MEH-2460
            out.producer_rejection_reason = owner_rejection_note(
                producer.rejection_reason_code,  # type: ignore[arg-type]
                producer.rejection_reason,  # type: ignore[arg-type]
            )
            # MEH-2210: the code + resubmission count ride with the reason.
            out.producer_rejection_reason_code = producer.rejection_reason_code  # type: ignore[assignment]
            out.producer_resubmission_count = producer.resubmission_count  # type: ignore[assignment]
    return out


async def _commit_and_refresh(db: Session, user: User) -> None:
    """Release the existing transaction on the default lane; reload on the
    checkout lane, so the new transaction cannot block a connection holder."""
    await run_db_worker_for_session(db, db.commit)
    await run_db_worker_for_session(db, db.refresh, user)
