"""MEH-3248 — who may be deleted, and through which door.

One authority for both doors that delete an account: the self-service
``POST /auth/me/delete`` (routers/auth.py) and the admin removal
``DELETE /admin/users/{id}`` (routers/admin_extra.py). Before this module the
admin door refused admins and the self-service door refused nobody, so an
admin, the protected super-admin included, could delete herself with one
request.

``is_super_admin`` lives here, not in admin_extra, because admin_extra imports
services.user_deletion at module top: a service importing back from that
router would be an import cycle in either load order.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any, Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.models import User
from app.schemas.site import StepAnswerCut
from app.services import email_change_guard, oauth_verifiers

# The admin door's texts are unchanged (MEH-2585). The self-service door gets
# its own: the person reading it IS the admin, and she cannot demote herself
# (admin_extra.update_user_role refuses a self-change), so the way out is
# the main admin (Refs MEH-4467: only that account removes the role).
ADMIN_DOOR_SUPER_ADMIN = "לא ניתן למחוק את האדמין הראשי"
ADMIN_DOOR_ADMIN = "לא ניתן למחוק אדמין. קודם מורידים את הרשאת האדמין."
SELF_DOOR_SUPER_ADMIN = "זה החשבון הראשי של האתר, ואי אפשר למחוק אותו."
SELF_DOOR_ADMIN = (
    "חשבון של מנהלת מערכת לא נמחק מכאן. כדי למחוק אותו, "
    "האדמין הראשי צריך קודם להסיר את הרשאת הניהול."
)


def is_super_admin(target: User) -> bool:
    """MEH-2890: the protected owner account, from SUPER_ADMIN_EMAIL (config).
    EXACT match on the stored address, as the old constant was: old rows keep
    their letter case, so «Owner@…» next to «owner@…» is another person's
    account and must not inherit the protection. Refs MEH-4259: a row written
    since then is stored lowercased, so the setting's lowercased form matches
    too (a mixed-case SUPER_ADMIN_EMAIL must not drop the protection of a
    lowercased admin row). Never true when the setting is empty — and
    production cannot run with it empty (config._load_settings refuses to boot)."""
    protected = settings.super_admin_email
    stored = (target.email or "").strip()
    return bool(protected) and stored in (protected, protected.lower())


OWNER_ONLY = "רק האדמין הראשי יכול לתת או להסיר הרשאות אדמין, ולחסום אדמינים."
SUPER_ADMIN_BLOCK = "לא ניתן לחסום את האדמין הראשי"


def is_owner_address(email: str) -> bool:
    """Whether ``email`` is SUPER_ADMIN_EMAIL, in any letter case. Whoever holds
    that address is the owner, so no other account may move onto it."""
    protected = settings.super_admin_email.strip().lower()
    return bool(protected) and email.strip().lower() == protected


def can_manage_admins(actor: User) -> bool:
    """Whether ``actor`` may decide who is an admin: only the protected owner
    account (Refs MEH-4467, Sapir 23/12/2026; Shopify keeps staff permissions
    with the store owner the same way). With no SUPER_ADMIN_EMAIL (dev, tests;
    production refuses to boot without it) there is no owner, so any admin may."""
    if actor.role != "admin":
        return False
    return is_super_admin(actor) or not settings.super_admin_email


def assert_can_manage_admins(actor: User) -> None:
    if not can_manage_admins(actor):
        raise HTTPException(
            status_code=403, detail=api_error_detail("admin_owner_only", OWNER_ONLY)
        )


def assert_can_toggle_block(actor: User, target: User) -> None:
    """The owner account is never blocked: a blocked owner could not sign in,
    and nobody else could undo it. Another admin is blocked or released by the
    owner alone. An owner already blocked may be released by any admin."""
    if is_super_admin(target):
        if not target.is_blocked:
            raise HTTPException(
                status_code=403,
                detail=api_error_detail(
                    "admin_super_admin_block_refused", SUPER_ADMIN_BLOCK
                ),
            )
    elif target.role == "admin":
        assert_can_manage_admins(actor)


def assert_deletable(target: User, *, door: Literal["self", "admin"]) -> None:
    """Raise 403 when ``target`` may not be deleted through ``door``.

    Rule (one rule, both doors): an admin account is never deleted while it is
    an admin — the role is removed first, by the main admin — and the
    super-admin is never deleted at all. Checked BEFORE any password or
    provider check, so an admin is not asked to type a password only to be
    refused afterwards.
    """
    if is_super_admin(target):
        raise HTTPException(
            status_code=403,
            detail=SELF_DOOR_SUPER_ADMIN if door == "self" else ADMIN_DOOR_SUPER_ADMIN,
        )
    if target.role == "admin":
        raise HTTPException(
            status_code=403,
            detail=SELF_DOOR_ADMIN if door == "self" else ADMIN_DOOR_ADMIN,
        )


# A provider token older than this is not a fresh sign-in (MEH-3248 / D15).
REAUTH_MAX_AGE_SECONDS = 5 * 60
# Approved string 17 (decisions doc 14/11). Also the 403 when the token fails.
REAUTH_REQUIRED = "כדי לאשר את המחיקה, היכנסו שוב עם {provider}."


class AccountDeleteRequest(BaseModel):
    """Body of POST /auth/me/delete. A session alone is not enough to delete
    an account (D15, same threat as MEH-3104's email change): an account with
    a password sends it; an account that signs in only with Google or Apple
    sends a fresh id_token from that provider."""

    password: str | None = Field(None, max_length=256)
    id_token: str | None = Field(None, max_length=8192)
    # MEH-4467: «למה אתם עוזבים?», optional; reaches the admin with no name.
    reason: StepAnswerCut | None = None


def _linked_providers(user: User) -> list[tuple[str, Callable[[str], Any]]]:
    """(stored provider id, verifier) for every provider linked to ``user``.
    An account linked to both may re-confirm with either (review finding,
    PR #4603): someone who signs in with Apple must not be asked for Google."""
    pairs: list[tuple[str, Callable[[str], Any]]] = []
    if user.google_id:
        pairs.append((str(user.google_id), oauth_verifiers.verify_google_token))
    if user.apple_id:
        pairs.append((str(user.apple_id), oauth_verifiers.verify_apple_token))
    return pairs


def _fresh_match(claims: Any, linked_id: str) -> bool:
    # DO NOT accept any valid token — it must be THIS account's provider id,
    # and recent, or a token for another account (or an old one) would pass.
    if not isinstance(claims, dict):
        return False
    issued_at = int(claims.get("iat") or 0)
    return (
        str(claims.get("sub") or "") == linked_id
        and time.time() - issued_at <= REAUTH_MAX_AGE_SECONDS
    )


def has_fresh_provider_sign_in(user: User, id_token: str | None) -> bool:
    """Whether ``id_token`` is a sign-in of the last 5 minutes with a Google or
    Apple identity linked to ``user``."""
    return bool(id_token) and any(
        _fresh_match(verify(str(id_token)), linked_id)
        for linked_id, verify in _linked_providers(user)
    )


def _reauth_error(user: User) -> HTTPException:
    provider = "Google" if user.google_id else "Apple"
    return HTTPException(
        status_code=403, detail=REAUTH_REQUIRED.format(provider=provider)
    )


def verify_deletion_credentials(
    db: Session, user: User, body: AccountDeleteRequest
) -> None:
    """Raise 403 unless ``body`` proves the person holding the session is the
    account owner. Order matters: a password account is judged by its password
    only, so a provider token can never stand in for it."""
    if user.password_hash:
        # MEH-4900: wrong tries are counted per account, together with the
        # other steps that ask for the password again.
        email_change_guard.lock_account(db, user)
        email_change_guard.check_current_password(
            user.id,  # type: ignore[arg-type]
            str(user.password_hash),
            body.password,
        )
        return
    if has_fresh_provider_sign_in(user, body.id_token):
        return
    raise _reauth_error(user)
