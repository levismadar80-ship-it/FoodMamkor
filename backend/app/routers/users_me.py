"""User self-service endpoints (MEH-16).

Sits at prefix /users/me and handles profile update + password change.
Account deletion is already served by POST /auth/me/delete — not duplicated
here to avoid two code paths on the same destructive action.

MEH-460 Pkg 2: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.
"""

import asyncio
from typing import cast
from datetime import datetime, timedelta, timezone

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.auth import (
    generate_fingerprint,
    get_current_user,
    hash_password,
)
from app.database import get_db
from app.models import User
from app.rate_limit import limiter

# MEH-306: cookie-issuance helpers live in routers/auth.py because login /
# register / OAuth all share them. change_password needs the same helpers
# to refresh cookies on the 204 (so /auth/refresh works after the password
# change). Importing the underscore-prefixed helpers crosses a module
# boundary, but the alternative is duplicating refresh + fingerprint
# cookie attributes — the single-source-of-truth wins. Future refactor:
# move both helpers to app/auth_cookies.py.
from app.services.account_guards import (  # MEH-3104, MEH-3248
    is_owner_address,
    is_super_admin,
)
from app.services import email_change_guard  # MEH-3425
from app.services import review_request_stop  # MEH-4069
from app.services.signup_race import user_by_email  # Refs MEH-4259
from app.services.email_failure_digest import email_undeliverable  # Refs MEH-4259
from app.routers.auth import (
    me_out,
    _commit_and_refresh,
    _set_fingerprint_cookie,
    _set_refresh_cookie,
)
from app.schemas.schemas import (
    EmailStatusOut,
    PasswordChange,
    ProfileUpdate,
    UserOut,
    UserPhoneOtpConfirmIn,
)
from app.services import one_time_secret, owner_passkey, user_phone_verify
from app.services.business_identity import (  # MEH-4077
    alert_after_edit,
    snapshot_before_edit,
)
from app.utils.phone import canonical_il_msisdn
from app.services.auth_emails import (
    send_email_changed_notice,
    send_password_changed_notice,
    send_verify_email,
)
from app.services.buyer_language import (  # MEH-4467
    SiteLocale,
    known_language,
    page_language,
)
from app.services.password_policy import validate_password
from app.utils.clock import utc_now
from app.utils.db_worker import run_db_worker_for_session

router = APIRouter(prefix="/users/me", tags=["users"])


def _change_email(
    db: Session, user: User, new_email: str, current_password: str | None
) -> str | None:
    """Move the account to `new_email`. Returns the raw verify token to mail
    when the address really changed, None when it did not. Only the token's
    hash is stored (one_time_secret), so the caller cannot read it back.

    MEH-3095: `email_verified` vouches for the address, not for the account.
    Keeping it across a change let a verified account move to an address nobody
    proved and keep every verified-only action. A new token also kills any link
    still pending for the old address.
    """
    # Refs MEH-4259: a change of letter case only is no change (one address).
    if new_email.strip().lower() == (user.email or "").strip().lower():
        return None
    # An account that signs in with Google or Apple keeps the provider's
    # address (the settings page already says so). The OAuth sign-in falls back
    # to matching by email, so an OAuth account parked on someone else's
    # address would catch that person's first sign-in.
    if user.google_id or user.apple_id:
        raise HTTPException(
            status_code=400, detail="אי אפשר לשנות את כתובת המייל בחשבון הזה."
        )
    # MEH-3104: the protected owner account is matched by exact email
    # (services/account_guards.is_super_admin); moving it would drop the protection.
    if is_super_admin(user):
        raise HTTPException(
            status_code=400, detail="אי אפשר לשנות את כתובת המייל בחשבון הזה."
        )
    # MEH-3104: a session alone is not enough to move the account. Without
    # this, a stolen session could change the address, ask for a password
    # reset there and take the account. MEH-3425: wrong passwords are capped
    # per account, and an account with no password gets its own message.
    email_change_guard.lock_account(db, user)
    email_change_guard.check_current_password(
        user.id,  # type: ignore[arg-type]
        user.password_hash,  # type: ignore[arg-type]
        current_password,
    )
    existing = user_by_email(db, new_email)
    # Refs MEH-4467: the owner's address is what makes the owner account, so
    # nobody moves onto it, also when no account holds it yet.
    if (existing and existing.id != user.id) or is_owner_address(new_email):
        raise HTTPException(status_code=409, detail="המייל כבר בשימוש")
    if user.email_verified:  # else the old address may be a stranger's
        review_request_stop.move(db, str(user.email), new_email)
    user.email = new_email  # type: ignore[assignment]
    user.email_verified = False  # type: ignore[assignment]
    # Write it even when it was already False here: the old address's link may
    # have been used since this request read the row (MEH-4467).
    flag_modified(user, "email_verified")
    raw_token, stored = one_time_secret.new_token()
    user.email_verify_token = stored  # type: ignore[assignment]
    user.email_verify_expires = utc_now() + timedelta(hours=24)  # type: ignore[assignment]
    # MEH-3104: a reset link mailed to the old address must not outlive it.
    user.reset_token = None  # type: ignore[assignment]
    user.reset_token_expires_at = None  # type: ignore[assignment]
    # Also one asked for since this request read the row (MEH-4467).
    flag_modified(user, "reset_token")
    flag_modified(user, "reset_token_expires_at")
    # MEH-3425: sign every other device out, as logout-all does. The caller's
    # device gets fresh cookies in update_profile and recovers via refresh.
    user.token_version = (user.token_version or 1) + 1  # type: ignore[assignment]
    return raw_token


def _queue_email_change_mails(
    background_tasks: BackgroundTasks,
    user: User,
    old_email: str,
    verify_token: str,
    language: str,
) -> None:
    """After the commit, off the request path.

    The verify link goes to the NEW address only (MEH-3095). The OLD address
    gets a notice (MEH-3104), so a takeover is not silent.
    """
    test_cause = bool(user.is_test)
    # The notice is queued FIRST: tasks run in order, so a failure in the
    # verify mail can never skip the warning to the old address.
    background_tasks.add_task(
        send_email_changed_notice,
        old_email,
        user.email,  # type: ignore[arg-type]
        test_cause=test_cause,
        locale=language,
    )
    if user.email_verify_token:
        background_tasks.add_task(
            send_verify_email,
            user.email,  # type: ignore[arg-type]
            user.name,  # type: ignore[arg-type]
            verify_token,
            test_cause=test_cause,
            locale=language,
        )


def _set_phone(db: Session, user: User, phone: str | None) -> None:
    """MEH-3302: a different number is unverified, and codes sent to the old
    one die. A reformatted SAME number keeps its verification."""
    before = canonical_il_msisdn(cast(str, user.phone)) if user.phone else None
    user.phone = phone  # type: ignore[assignment]
    after = canonical_il_msisdn(phone) if phone else None
    if before != after:
        user_phone_verify.on_phone_changed(db, user)


@router.patch("", response_model=UserOut)
@limiter.limit("10/hour")
def update_profile(  # noqa: PLR0913 — FastAPI-injected; MEH-3425 added response for the cookie re-arm
    request: Request,
    data: ProfileUpdate,
    background_tasks: BackgroundTasks,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    locale: SiteLocale = None,
) -> UserOut:
    """Update the current user's name and/or email.

    - Name is trimmed and must be non-empty.
    - Email uniqueness is re-checked; collisions are rejected with 409.
    - MEH-3095: a changed email is an unproved one. The account goes back to
      unverified and a fresh link is mailed to the NEW address.
    - MEH-3104: the OLD address gets a notice that the address changed.
    """
    # MEH-375: snapshot avatar BEFORE mutation so we can destroy the
    # prior Cloudinary asset AFTER db.commit succeeds.
    old_avatar = user.avatar_url

    # MEH-1626 chunk 2: name/phone are domain-typed on ProfileUpdate now, and
    # their validators normalize empty input to None (the MEH-1537 convention).
    # That breaks the `is not None` idiom used below for the untyped fields:
    # it cannot tell "field omitted — leave alone" from "field sent as empty —
    # clear it", so a PATCH clearing a phone became a silent no-op. `model_
    # fields_set` carries exactly that distinction (it holds the keys the
    # client actually sent), so the caller's intent survives the normalization.
    #
    # name needs no empty-check here any more: _sanitized_person_name raises on
    # a value that sanitizes away, so `name: "   "` is a 422 from the schema —
    # louder than the old handler-side check, and it can no longer be swallowed.
    sent = data.model_fields_set
    email_changed: str | None = None  # the raw verify token when it changed

    if "name" in sent and data.name is not None:
        user.name = data.name  # type: ignore[assignment]

    # MEH-4856: `null` is the one value the schema lets through, and it means
    # «remove my photo».
    if "avatar_url" in sent:
        user.avatar_url = None  # type: ignore[assignment]

    if data.city is not None:
        user.city = data.city.strip() or None  # type: ignore[assignment]

    # MEH-4077: a business's identity includes its accounts' phone and email,
    # so an owner changing either can make it match another business.
    identity_before = snapshot_before_edit(
        db,
        user.producer_id,  # type: ignore[arg-type]
        "phone" in sent or data.email is not None,
    )

    if "phone" in sent:
        _set_phone(db, user, data.phone)

    old_email = str(user.email)
    if data.email is not None:
        email_changed = _change_email(
            db, user, data.email.lower(), data.current_password
        )

    try:
        db.commit()
    except IntegrityError:
        # Two changes to one address at once: the unique index decides, and
        # the loser gets the same 409 as the check above, not a 500.
        db.rollback()
        if not email_changed:
            raise
        raise HTTPException(status_code=409, detail="המייל כבר בשימוש")
    db.refresh(user)
    alert_after_edit(
        db,
        background_tasks,
        user.producer_id,  # type: ignore[arg-type]
        identity_before,
        bool(user.is_test),
    )

    if email_changed:
        _queue_email_change_mails(
            background_tasks, user, old_email, email_changed, page_language(locale)
        )
        # MEH-3425: token_version moved, so re-arm THIS device only (the
        # change_password / logout-all pattern); other devices get 401.
        _set_refresh_cookie(response, user)
        _set_fingerprint_cookie(response, generate_fingerprint())

    # MEH-375: post-commit destroy of a removed avatar. External-cleanup
    # rule: destroy only after commit so a constraint failure leaves DB and
    # Cloudinary in sync.
    if old_avatar and old_avatar != user.avatar_url:
        from app.cloudinary_utils import destroy_image

        destroy_image(old_avatar, context="users_me.update_profile avatar", db=db)  # type: ignore[arg-type]

    return me_out(db, user)


def _check_password_again(db: Session, user: User, password: str) -> None:
    """The row is free again on return: the checks of the new password that
    follow ask an outside service."""
    email_change_guard.lock_account(db, user)
    email_change_guard.check_current_password(
        user.id,  # type: ignore[arg-type]
        user.password_hash,  # type: ignore[arg-type]
        password,
    )
    db.commit()
    db.refresh(user)


@router.patch("/password", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("5/hour")
async def change_password(  # noqa: PLR0913 — +background_tasks (MEH-3591)
    request: Request,
    data: PasswordChange,
    response: Response,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
    locale: SiteLocale = None,
) -> None:
    """Change the current user's password.

    Rejects OAuth-only accounts (no existing password_hash) with a
    400 so the frontend can render a "you signed in with Google/Apple"
    explainer instead of a generic error.

    MEH-306: 204 body contract preserved. Set-Cookie headers re-issue
    the refresh + fingerprint cookies so the same device can recover
    via POST /auth/refresh — without these, the rotated
    password_changed_at would invalidate the caller's existing refresh
    cookie (cookie.iat < password_changed_at → /auth/refresh 401),
    and the user would be forced to re-login. Other devices are still
    kicked because their refresh cookies are unchanged and pre-date
    password_changed_at (MEH-305 iat gate).
    """
    if not user.password_hash:
        # MEH-3600: name the provider this account actually signs in with, so
        # the line stays true when Apple sign-in is switched on (Sapir 21/11).
        provider = "Google" if user.google_id else "Apple" if user.apple_id else None
        raise HTTPException(
            status_code=400,
            detail=(
                f"לחשבון הזה אין סיסמה, כי הכניסה אליו היא דרך {provider}."
                if provider
                else "לחשבון הזה אין סיסמה."
            ),
        )
    # MEH-306: bcrypt verify blocks ~50-200ms; offload to a thread
    # so the async handler doesn't block the event loop. MEH-4900: wrong tries
    # are counted per account, whatever the IP.
    await run_db_worker_for_session(
        db, _check_password_again, db, user, data.current_password
    )
    # MEH-306: full policy + reuse check. current_hash blocks "rotate to
    # the same password" — common pattern when users are forced to "change"
    # but don't want to remember a new one. HIBP fail-open is internal.
    # Order matters: the password check (above) runs first so a wrong-current
    # caller gets 403, not 422. Per workflow rule 6 (guard test invariant).
    result = await validate_password(data.new_password, current_hash=user.password_hash)  # type: ignore[arg-type]
    if not result.ok:
        raise HTTPException(status_code=422, detail={"failures": result.failures})
    # Read before the commit: a failure here then leaves nothing half done.
    passkeys = await run_db_worker_for_session(db, owner_passkey.count, db, user)
    # MEH-306: bcrypt hash also blocks; offload.
    user.password_hash = await asyncio.to_thread(hash_password, data.new_password)  # type: ignore[arg-type]
    # MEH-306: stamp the column → MEH-305 invalidates all sessions whose
    # iat predates this timestamp, including this device's current access
    # token. Set-Cookie below re-arms only the caller's device.
    user.password_changed_at = datetime.now(timezone.utc)  # type: ignore[assignment]
    # MEH-4715: release the transaction before reloading on the checkout lane.
    await _commit_and_refresh(db, user)
    # MEH-3591: the account's address hears about it, after the commit.
    background_tasks.add_task(
        send_password_changed_notice,
        user.email,  # type: ignore[arg-type]
        test_cause=bool(user.is_test),
        passkeys=passkeys,
        locale=page_language(locale),
    )
    # MEH-306: Set-Cookie on the 204 response. Body stays empty (frontend
    # auth-context.js:145 contract preserved); fresh cookies arrive in the
    # response headers so /auth/refresh succeeds on this device. Other
    # devices keep their stale refresh cookies and get 401 on next refresh.
    fp = generate_fingerprint()
    _set_refresh_cookie(response, user)
    _set_fingerprint_cookie(response, fp)
    return None


# ============================================================
# MEH-3302 (D14): verify the user's phone before WhatsApp alerts go to it
# ============================================================
_NO_PHONE = "לא נמצא מספר טלפון בפרופיל"
_TOO_MANY = "יותר מדי ניסיונות. נסו שוב עוד מעט."
_BAD_CODE = "קוד שגוי או שפג תוקפו. נסו שוב."


@router.post("/verify-phone", status_code=200, response_model=None)
@limiter.limit("3/10minute")
def send_user_phone_otp(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Send a 6-digit WhatsApp code to the user's own phone.

    Caps live in the service (3/user/day, 3/phone/day); this limit is the
    burst layer. A number that last told us «הסר» gets no code, and the
    answer is the same «could not send» a provider failure gives, so the
    route does not reveal what a number replied.
    """
    # Local import: producer_me_review imports a large router graph; the
    # helpers are shared on purpose (one WhatsApp OTP template, one test-mode
    # gate), not copied.
    from app.routers.producer_me import OTP_NOT_SENT
    from app.routers.producer_me_review import (
        _otp_test_code_for,
        _send_whatsapp_otp,
    )

    fixed = _otp_test_code_for(user.phone) if user.phone else None  # type: ignore[arg-type]
    decision = user_phone_verify.prepare_send(db, user, fixed_code=fixed)
    if decision.outcome == "no_phone":
        raise HTTPException(status_code=400, detail=_NO_PHONE)
    if decision.outcome == "already_verified":
        return {"detail": "הטלפון כבר מאומת"}
    if decision.outcome == "capped":
        raise HTTPException(status_code=429, detail=_TOO_MANY)
    if decision.outcome == "opted_out":
        raise HTTPException(status_code=503, detail=OTP_NOT_SENT)
    if fixed is None:
        _send_whatsapp_otp(
            user.phone,  # type: ignore[arg-type]
            decision.code or "",
            test_cause=bool(user.is_test),
        )
    return {"detail": "קוד נשלח"}


@router.post("/verify-phone/confirm", status_code=200, response_model=None)
@limiter.limit("5/minute")
def confirm_user_phone_otp(
    request: Request,
    body: UserPhoneOtpConfirmIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    if not user_phone_verify.confirm(db, user, body.code):
        raise HTTPException(status_code=400, detail=_BAD_CODE)
    return {"detail": "הטלפון אומת"}


@router.put("/locale", status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("30/hour")
def keep_site_language(
    request: Request,
    locale: SiteLocale = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """The language of the page she is on, for the emails that come later
    (MEH-4467). DO NOT read a missing or unknown one as Hebrew: here it changes
    nothing, or a page newer than the server would reset her."""
    known = known_language(locale)
    if known is not None and known != user.locale:
        user.locale = known
        db.commit()


@router.get("/email-status", response_model=EmailStatusOut)
@limiter.limit("60/minute")
def get_email_status(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> EmailStatusOut:
    """The owner dashboard's «our emails bounce» banner reads this (Refs
    MEH-4259, Sapir's choice 09/12/2026). Derived from email_events each
    time, so it clears on the next delivered email."""
    return EmailStatusOut(
        undeliverable=email_undeliverable(db, user.id),  # type: ignore[arg-type]
        email=user.email,
        can_change=not (user.google_id or user.apple_id or is_super_admin(user)),
    )
