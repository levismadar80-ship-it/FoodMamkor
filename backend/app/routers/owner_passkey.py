# guard-ok: backend/pyproject.toml is deny-listed for CC, so its [tool.mypy].files line waits for a person. It passes mypy --strict (PR body).
"""
Module:    routers/owner_passkey
Purpose:   A business owner's passkeys: list, add and remove them, and sign in
           with one instead of a password.
Touches:   admin_passkeys; the session cookies (through routers/auth.py
           issue_session); one notice mail per change.
Does NOT:  Serve admins. Theirs is /auth/passkey, a second step after the
           password (routers/admin_passkey.py). Every route here acts on the
           signed-in account only.
Related:   services/owner_passkey.py (who may, and the sign-in check).
History:   MEH-4467 (creation, 24/12/2026).
"""

from uuid import UUID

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

from app.api_errors import api_error_detail
from app.auth import (
    end_presented_session,
    require_producer,
    require_verified_producer,
)
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.routers.admin_passkey import _CAP, _FAILED, _OFF, _out, _own_passkey
from app.routers.auth import issue_session
from app.schemas.admin_passkey import (
    CeremonyOptions,
    LoginVerify,
    PasskeyOut,
    RegisterVerify,
)
from app.schemas.owner_passkey import IdentityProof, OwnerPasskeyList
from app.schemas.registration import Token
from app.services import admin_passkey as pk
from app.services import owner_passkey
from app.services.auth_emails import send_passkey_notice

router = APIRouter(prefix="/auth/owner-passkey", tags=["auth"])


def _require_on() -> None:
    if not owner_passkey.is_on():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("admin_passkey_unavailable", _OFF),
        )


def _failed(status_code: int) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail=api_error_detail("admin_passkey_verification_failed", _FAILED),
    )


def _full() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=api_error_detail("admin_passkey_limit_reached", _CAP),
    )


# --- managing the account's passkeys (signed in) ------------------------------


@router.get("", response_model=OwnerPasskeyList)
def list_owner_passkeys(
    user: User = Depends(require_producer), db: Session = Depends(get_db)
) -> OwnerPasskeyList:
    return OwnerPasskeyList(
        enabled=owner_passkey.is_on(),
        passkeys=[_out(r) for r in pk.passkeys_of(db, user)],
        proofs=owner_passkey.proofs(user),
    )


@router.post("/register/options", response_model=CeremonyOptions)
@limiter.limit("10/minute")
def owner_register_options(
    request: Request,
    proof: IdentityProof,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> CeremonyOptions:
    """Only a verified address: whoever signs up with somebody else's could
    otherwise leave a way in that outlives that person's password reset."""
    _require_on()
    user = owner_passkey.lock(db, user)
    if len(pk.passkeys_of(db, user)) >= pk.MAX_PASSKEYS:
        raise _full()
    owner_passkey.check_identity(user, proof.password, proof.id_token)
    options, ticket = owner_passkey.new_device_options(db, user)
    return CeremonyOptions(ticket=ticket, options=options)


@router.post("/register/verify", response_model=PasskeyOut)
@limiter.limit("10/minute")
def owner_register_verify(
    request: Request,
    data: RegisterVerify,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> PasskeyOut:
    """The ticket is the proof of identity: only register/options gives one."""
    _require_on()
    user = owner_passkey.lock(db, user)
    try:
        ticket_user, challenge, _jti = pk.open_ticket(
            db, data.ticket, owner_passkey.REGISTER
        )
        if ticket_user.id != user.id:
            raise pk.PasskeyError("other account")
        row = pk.register(db, user, challenge, data.credential, data.name)
        db.commit()
    except pk.PasskeyError as exc:
        db.rollback()
        raise _full() if str(exc) == "cap" else _failed(400)
    except IntegrityError:
        # Two registrations of one credential at once: the unique index wins.
        db.rollback()
        raise _failed(400)
    background_tasks.add_task(
        send_passkey_notice,
        user.email,  # type: ignore[arg-type]
        added=True,
        test_cause=bool(user.is_test),
    )
    return _out(row)


@router.post("/{passkey_id}/delete", response_model=Token)
@limiter.limit("10/minute")
def delete_owner_passkey(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    response: Response,
    passkey_id: UUID,
    proof: IdentityProof,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Token:
    """Works while the feature is off too: a passkey can always be removed."""
    user = owner_passkey.lock(db, user)
    row = _own_passkey(db, user, passkey_id)
    owner_passkey.check_identity(user, proof.password, proof.id_token)
    db.delete(row)
    # A device is mostly removed because it is lost: whoever has it is signed
    # out with it. This one gets a new session in the same answer.
    user.token_version = (user.token_version or 1) + 1  # type: ignore[assignment]
    db.commit()
    db.refresh(user)
    background_tasks.add_task(
        send_passkey_notice,
        user.email,  # type: ignore[arg-type]
        added=False,
        test_cause=bool(user.is_test),
    )
    end_presented_session(request, db)
    return Token(access_token=issue_session(response, user))


# --- signing in (no session yet) ----------------------------------------------


@router.post("/login/options", response_model=CeremonyOptions)
@limiter.limit("30/minute")
def owner_login_options(request: Request) -> CeremonyOptions:
    _require_on()
    options, ticket = owner_passkey.login_options()
    return CeremonyOptions(ticket=ticket, options=options)


@router.post("/login/verify", response_model=Token)
@limiter.limit("10/minute")
def owner_login_verify(
    request: Request,
    response: Response,
    data: LoginVerify,
    db: Session = Depends(get_db),
) -> Token:
    _require_on()
    try:
        user = owner_passkey.sign_in(db, data.ticket, data.credential)
    except owner_passkey.UnknownPasskey:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=api_error_detail(
                "owner_passkey_unknown",
                "אי אפשר יותר להיכנס מהמכשיר הזה בלי סיסמה. אפשר להיכנס עם סיסמה או עם Google.",
            ),
        )
    except pk.PasskeyError:
        db.rollback()
        raise _failed(status.HTTP_401_UNAUTHORIZED)
    # DO NOT move below the commit: it frees the passkey's row, and a removal
    # that waited for it bumps token_version. Read after that, the new version
    # would keep the removed device signed in.
    token = issue_session(response, user)
    db.commit()
    end_presented_session(request, db)
    return Token(access_token=token)
