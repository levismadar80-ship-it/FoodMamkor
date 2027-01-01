# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   address_move
Purpose:  What the link of an address change does: the account moves, the old
          address hears about it, and the browser that asked stays signed in.
Touches:  users (through email_change.confirm_move), staff membership, commits;
          response cookies (through the `issue_session` the caller passes in).
Does NOT: decide whether the link is good (services/email_change.py), or
          handle the link of a sign-up (services/verify_session.py).
Related:  routers/auth.py `_use_verify_token` (the only caller).
History:  Refs MEH-4467 (creation, 31/12/2026, taken out of routers/auth.py).
"""

import logging
from collections.abc import Callable
from typing import Any, cast
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import (
    decode_refresh_token,
    is_ended,
    read_refresh_cookie,
    session_id_of,
)
from app.models import User
from app.services import email_change
from app.services.auth_emails import send_email_changed_notice
from app.services.business_identity import (  # MEH-4077
    alert_after_edit,
    snapshot_before_edit,
)
from app.services.buyer_language import user_language
from app.services.staff_membership import end_staff_membership  # MEH-4138
from app.services.verify_session import VERIFIED_DETAIL

logger = logging.getLogger(__name__)

# The id and the start of the session that goes on -> its new access token.
IssueSession = Callable[[UUID | None, int | None], str]


def finish_move(
    request: Request,
    background_tasks: BackgroundTasks,
    user: User,
    db: Session,
    issue_session: IssueSession,
) -> dict[str, Any]:
    """Move the account whose row the caller locked, and build the reply.
    `issue_session` is passed in, bound to the response and the user: it lives
    in routers/auth.py, which imports this module."""
    session = _live_session_of(request, user, db)
    producer_id = cast(UUID, user.producer_id)
    before = snapshot_before_edit(db, producer_id, True)
    old_email = email_change.confirm_move(db, user)
    if user.producer_id:
        end_staff_membership(db, None, str(user.email))  # MEH-4138: proved now
    try:
        db.commit()
    except IntegrityError:
        # Someone took the address between the check and here.
        db.rollback()
        raise HTTPException(status_code=409, detail=email_change.TAKEN_DETAIL)
    db.refresh(user)
    logger.info("[VERIFY-EMAIL] address_changed user_id=%s", user.id)
    # MEH-3104: the OLD address hears about it, so a takeover is not silent.
    background_tasks.add_task(
        send_email_changed_notice,
        old_email,
        str(user.email),
        test_cause=bool(user.is_test),
        locale=user_language(user),
    )
    alert_after_edit(db, background_tasks, producer_id, before, bool(user.is_test))
    if session is None:
        return {"detail": VERIFIED_DETAIL}
    # Every device was signed out; the one that asked and is still signed in
    # to this very account goes on.
    return {
        "detail": VERIFIED_DETAIL,
        "access_token": issue_session(session_id_of(session), session.get("auth_time")),
        "token_type": "bearer",
    }


def _live_session_of(
    request: Request, user: User, db: Session
) -> dict[str, Any] | None:
    """The claims of this browser's session when it is a live one of `user`'s
    (the checks of /auth/refresh). None for no session and for anyone else's."""
    claims = decode_refresh_token(read_refresh_cookie(request) or "")
    if claims is None or claims.get("sub") != str(user.id):
        return None
    if claims.get("tv") != user.token_version or is_ended(db, claims):
        return None
    changed = user.password_changed_at
    if changed is not None and claims.get("iat", 0) < int(changed.timestamp()):
        return None
    return claims
