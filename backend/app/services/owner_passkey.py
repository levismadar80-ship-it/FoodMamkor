# guard-ok: backend/pyproject.toml is deny-listed for CC, so its [tool.mypy].files line waits for a person. It passes mypy --strict (PR body).
"""
Module:    services/owner_passkey
Purpose:   A business owner signs in with a passkey alone: no email and no
           password typed. Which account it is comes from the passkey itself.
Touches:   admin_passkeys (the one passkey table; read and write).
Does NOT:  Open a session or send mail (routers/owner_passkey.py), and never
           lets an admin in: an admin's passkey is a second step, after the
           password (services/admin_passkey.py). The WebAuthn checks and the
           tickets are that module's too.
Related:   services/account_guards.py (fresh Google / Apple sign-in),
           services/email_change_guard.py (the wrong-password budget).
History:   MEH-4467 (creation, 24/12/2026).
"""

from __future__ import annotations

import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy.orm import Session
from webauthn import generate_authentication_options, options_to_json
from webauthn.helpers.structs import (
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.models import User
from app.models.admin_passkeys import AdminPasskey
from app.services import admin_passkey as pk
from app.services import email_change_guard
from app.services.account_guards import has_fresh_provider_sign_in

# Off until the screens that use it are live. A constant and not a setting:
# turning it on is a reviewed change, together with those screens.
OWNER_PASSKEYS_ON = False

REGISTER = "owner_register"
LOGIN = "owner_login"


class UnknownPasskey(pk.PasskeyError):
    """The device offered a passkey this site no longer has. The page can then
    tell the device to stop offering it (signalUnknownCredential)."""


def is_on() -> bool:
    return OWNER_PASSKEYS_ON and pk.enabled()


def count(db: Session, user: User) -> int:
    """How many passkeys sign in to this account with no password."""
    if user.role != "producer" or not is_on():
        return 0
    return len(pk.passkeys_of(db, user))


def lock(db: Session, user: User) -> User:
    """The account's row, locked and read again: password guesses, the passkey
    cap and the role are then checked one request at a time."""
    locked = (
        db.query(User)
        .filter(User.id == user.id)
        .with_for_update()
        .populate_existing()
        .one()
    )
    return require_producer(locked)


def proofs(user: User) -> list[str]:
    """What this account can show before a passkey is added or removed."""
    if user.password_hash:
        return ["password"]
    linked = (("google", user.google_id), ("apple", user.apple_id))
    return [name for name, linked_id in linked if linked_id]


def check_identity(user: User, password: str | None, id_token: str | None) -> None:
    """Raise unless the person at the keyboard is the account's owner.

    A session is never enough: whoever holds a stolen one would leave with a
    way in that outlives it. A passkey is not asked for either, so an owner
    whose only device is lost can still remove it.
    """
    if user.password_hash:
        email_change_guard.check_current_password(
            user.id,  # type: ignore[arg-type]
            str(user.password_hash),
            password,
        )
        return
    if not has_fresh_provider_sign_in(user, id_token):
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "admin_passkey_reauth_required", "צריך לאשר את הזהות לפני השינוי"
            ),
        )


def new_device_options(db: Session, user: User) -> tuple[dict[str, Any], str]:
    # A key the device can offer by itself: with no email typed there is no
    # list of keys to send it.
    return pk.registration_options(
        db, user, purpose=REGISTER, resident_key=ResidentKeyRequirement.REQUIRED
    )


def login_options() -> tuple[dict[str, Any], str]:
    """The same answer for everyone: no account is named, none is revealed."""
    opts = generate_authentication_options(
        rp_id=pk.rp_id(), user_verification=UserVerificationRequirement.REQUIRED
    )
    options: dict[str, Any] = json.loads(options_to_json(opts))
    return options, pk.create_ticket(None, LOGIN, opts.challenge)


def _bytes(value: Any) -> bytes:
    try:
        return pk._unb64(str(value or ""))
    except ValueError as exc:
        raise pk.PasskeyError("encoding") from exc


def sign_in(db: Session, ticket: str, credential: dict[str, Any]) -> User:
    """The owner this passkey belongs to. Raises PasskeyError; the caller rolls
    back on one and commits otherwise."""
    claims, challenge, jti = pk.read_ticket(ticket, LOGIN)
    pk.spend_ticket(jti)
    # Row lock: one answer sent twice at once is checked one at a time, and the
    # second meets the first one's last_used_at below.
    row = (
        db.query(AdminPasskey)
        .filter(
            AdminPasskey.credential_id
            == _bytes(credential.get("rawId") or credential.get("id"))
        )
        .with_for_update()
        .first()
    )
    if row is None:
        raise UnknownPasskey("unknown credential")
    # Spent tickets live in process memory, so a restart forgets them. The
    # passkey's own last use does not: a ticket older than it was used already.
    if (
        row.last_used_at
        and float(claims.get("at") or 0) <= row.last_used_at.timestamp()
    ):
        raise pk.PasskeyError("ticket spent")
    user = db.query(User).filter(User.id == row.user_id).one()
    response = credential.get("response")
    handle = response.get("userHandle") if isinstance(response, dict) else None
    if _bytes(handle) != user.id.bytes:
        raise pk.PasskeyError("user handle")
    # DO NOT drop the role check: the admin site and this one share an rp id,
    # so an admin's passkey reaches this door too.
    if user.role != "producer" or user.is_blocked:
        raise pk.PasskeyError("account")
    pk.authenticate(db, user, challenge, credential)
    return user
