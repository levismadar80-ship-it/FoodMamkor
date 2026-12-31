# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   email_change
Purpose:  An account's address changes only when the NEW address is proved.
          PATCH /users/me writes the wish down (`ask_move`); the link mailed to the
          new address makes the change (`confirm_move`). Until then sign-in, resets
          and every mail stay on the old address, so a typing mistake costs
          nothing (Sapir, 30/12/2026).
Touches:  users.pending_email, .pending_email_token (sha256), .pending_email_expires,
          .pending_email_version; on `confirm_move` also email, email_changed_at,
          email_verified, the verify and reset tokens and token_version.
Does NOT: check the password or who may change (routers/users_me.py
          `_change_email`); commit; send mail; open a session.
Related:  routers/auth.py `_use_verify_token` (the link lands there);
          services/address_move.py (the reply to that link);
          docs/SECURITY.md 17d.
History:  Refs MEH-4467 (creation, 30/12/2026).
"""

from datetime import timedelta
from typing import cast

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models import User
from app.services import one_time_secret
from app.services.account_guards import is_owner_address, is_super_admin
from app.services.signup_race import user_by_email
from app.utils.clock import utc_now

LINK_LIFE = timedelta(hours=24)
TAKEN_DETAIL = api_error_detail("email_taken", "המייל כבר בשימוש")
FIXED_DETAIL = api_error_detail(
    "email_change_not_allowed", "אי אפשר לשנות את כתובת המייל בחשבון הזה."
)
DEAD_LINK_DETAIL = api_error_detail("verify_link_expired", "קישור האימות פג תוקף")


def ask_move(user: User, new_email: str) -> str:
    """Write down the wished address. Returns the raw token for the link; only
    its hash is stored. A second wish replaces the first, and its link dies."""
    raw, stored = one_time_secret.new_token()
    user.pending_email = new_email
    user.pending_email_token = stored
    user.pending_email_expires = utc_now() + LINK_LIFE
    user.pending_email_version = user.token_version or 1
    return raw


def new_link(user: User) -> tuple[str, bool]:
    """What «send again» sends: a fresh token, and True when it is for the new
    address. While a change waits, also after its 24 hours, the link goes there;
    with no live wish it confirms the address the account has."""
    if _still_meant(user):
        return ask_move(user, str(user.pending_email)), True
    raw, stored = one_time_secret.new_token()
    user.email_verify_token = stored  # type: ignore[assignment]  # email_verify_token is a Column() string; the stored hash is its value
    user.email_verify_expires = utc_now() + LINK_LIFE  # type: ignore[assignment]  # email_verify_expires is a Column() datetime; mypy types the field as Column[datetime]
    return raw, False


def forget_move(user: User) -> None:
    """Drop the wish. Its link is dead from here on."""
    user.pending_email = None
    user.pending_email_token = None
    user.pending_email_expires = None
    user.pending_email_version = None


def waiting_address(user: User) -> str | None:
    """The address that waits for its link, or None when nothing does."""
    if not _still_meant(user) or user.pending_email_expires < utc_now():
        return None
    return cast(str, user.pending_email)


def _still_meant(user: User) -> bool:
    """False when there is no wish, or the account was locked down since.

    A wish does not outlive the sessions of its moment. «Sign out everywhere»
    raises token_version, and a new password stamps password_changed_at: after
    either, a link that a thief asked for must not move the account. Read from
    those two, so a new sign-out path is covered without a call here.
    """
    if not user.pending_email or user.pending_email_expires is None:
        return False
    if user.pending_email_version != (user.token_version or 1):
        return False
    changed = user.password_changed_at
    asked = user.pending_email_expires - LINK_LIFE
    return changed is None or bool(changed <= asked)


def user_by_link(db: Session, token: str) -> User | None:
    """The account this link belongs to, its row locked: two requests with one
    link must not both pass. None when it is not a link of a change."""
    return (
        db.query(User)
        .filter(User.pending_email_token == one_time_secret.token_hash(token))
        .with_for_update()
        .first()
    )


def confirm_move(db: Session, user: User) -> str:
    """Move the account to the proved address. Returns the old one. The caller
    holds the row and commits; the unique index is the last word on a race."""
    new_email = waiting_address(user)
    if new_email is None or getattr(user, "is_blocked", False):
        raise HTTPException(status_code=410, detail=DEAD_LINK_DETAIL)
    # Asked again here: a day may have passed. Google or Apple may be linked
    # since, and someone else may hold the address by now.
    taken = user_by_email(db, new_email)
    if (taken and taken.id != user.id) or is_owner_address(new_email):
        raise HTTPException(status_code=409, detail=TAKEN_DETAIL)
    if user.google_id or user.apple_id or is_super_admin(user):
        raise HTTPException(status_code=410, detail=FIXED_DETAIL)
    old_email = str(user.email)
    user.email = new_email  # type: ignore[assignment]  # users.email is a Column() string; the confirmed new address is its value
    user.email_verified = True  # type: ignore[assignment]  # email_verified is a Column() bool; the new address was just confirmed
    # The «our emails do not reach you» banner counts failures since this moment:
    # the older ones are about the old address (email_failure_digest.py).
    user.email_changed_at = utc_now()
    # Links mailed to the old address must not outlive it (MEH-3095, MEH-3104).
    user.email_verify_token = None  # type: ignore[assignment]  # email_verify_token is nullable; None voids the old link
    user.email_verify_expires = None  # type: ignore[assignment]  # email_verify_expires is nullable; None voids the old link
    user.reset_token = None  # type: ignore[assignment]  # reset_token is nullable; None voids a reset link sent to the old address
    user.reset_token_expires_at = None  # type: ignore[assignment]  # reset_token_expires_at is nullable; None goes with the voided reset link
    forget_move(user)
    # MEH-3425: every device is signed out, as logout-all does.
    user.token_version = (user.token_version or 1) + 1  # type: ignore[assignment]  # token_version is a Column() int; mypy reads the sum as a column expression, at run time it is an int
    return old_email
