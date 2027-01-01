"""
Module:   producer_owner_invite_existing
Purpose:  Accept an owner invite on an account that ALREADY EXISTS (MEH-3256,
          grill retro D8). Until now `/auth/owner-invite/accept` only created a
          new account, so a business owner who had once signed up as a
          consumer got «האימייל הזה כבר רשום» and no way forward.
Touches:  producers (the invite columns, via the shared `_claim_invite`),
          users (the signed-in row: role, producer_id, is_producer,
          token_version, terms stamp). Background: the code email, the
          admin notification and the business-approved email.
Does NOT: take a password or an address — she is signed in, the account's
          verified address receives the code, and her password is untouched.
          Does not create a users row (that is `/accept`). Does not hand a
          business to an admin account or to an account that already has one.
Related:  backend/app/routers/producer_owner_invite.py (`_linked_page`,
          `_mint_code`, `_verify_email_code`, `has_owner`, `_claim_invite` —
          reused, never copied) · backend/app/auth.py `require_verified_email`.
History:  MEH-3256 (creation; design by the stronger-model review 14/11:
          authenticated accept instead of a password on the invite page);
          MEH-3675 (a fresh Google sign-in replaces the code, step 3).

ORDER (each refusal is placed where it costs nothing):
  1. a dead link → 404 (a fact about the link the caller holds);
  2. an admin account → 403, an account with a business → 409;
  3. the user row is locked FOR UPDATE and re-read: step 2 again, plus
     blocked / unverified / a session revoked since auth (token_version), so
     two tabs accepting two links on one account cannot both win and a
     session revoked mid-request cannot finish. Lock order: user, then
     producer, as in claim_producer and detach_owner (MEH-4821; it was the
     other way round here) — a future writer touching both keeps it;
  4. the email code → 422 (one attempt spent). Its conditional UPDATE takes
     the PRODUCER row lock. Or, MEH-3675, a fresh Google sign-in of this
     account (`services/owner_invite_google.py`), which takes the same lock
     explicitly;
  5. `has_owner` → 409, then the shared conditional UPDATE claims the link;
  6. the user becomes the owner, `token_version` is bumped (every older
     session is now a consumer session and must not survive), and a fresh
     session is issued.
"""

from datetime import datetime, timezone
from typing import Any

import structlog
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Request,
    Response,
)
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import (
    account_under_lock,
    _EMAIL_UNVERIFIED_DETAIL,
    require_verified_email,
    signed_in_at,
)
from app.constants import SIGN_IN_OVER_DETAIL, TERMS_VERSION
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.services.admin_producer_emails import (  # moved out of routers.admin (MEH-3267)
    _producer_approved_body,
    _producer_approved_html,
)
from app.services.account_guards import is_super_admin
from app.routers.auth import issue_session
from app.routers.producer_owner_invite import (
    _ALREADY_OWNED,
    _LINK_INVALID,
    _LIVE_STATUS,
    _NO_CODE,
    _accept_plan,
    _claim_invite,
    _linked_page,
    _mint_code,
    _verify_email_code,
)
from app.schemas.owner_invite_existing import (
    OwnerInviteExistingAccept,
    OwnerInviteExistingCodeRequest,
)
from app.schemas.schemas import Token
from app.services import billing_track, indexnow
from app.services.auth_emails import send_owner_invite_code_email
from app.services.auth_notifications import (
    notify_admin_owner_invite_accepted,
    notify_admin_shop_connected,
)
from app.services.booking_still_true import cause_ref
from app.services.business_owner import has_owner
from app.services.draft_claimed_sends import queue_draft_claimed
from app.services.email import send_email
from app.services.owner_link import claim_by_link, page_state  # MEH-4821
from app.services.social_consent import consent_if_ticked
from app.services.owner_invite_google import (  # MEH-3675
    fresh_google_signin_matches,
    lock_invite_row,
)
from app.services.farmer_declaration import farmer_declaration_stamp_for_existing
from app.services.review_conflicts import recompute_after_owner_linked  # MEH-3258
from app.services.social_post_queue import queue_social_post_after_commit
from app.services.staff_membership import end_staff_membership

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/auth/owner-invite", tags=["auth"])

# Copy approved by the stronger-model review, 14/11 (Sapir's standing rule).
_CODE_SENT = "הקוד בדרך לתיבת המייל של החשבון"
_ADMIN_ACCOUNT = (
    "חשבון ניהול לא יכול להיות בעלים של בית עסק. "
    "אפשר להיכנס עם חשבון אחר ולפתוח שוב את הקישור."
)
_HAS_BUSINESS = (
    "לחשבון הזה כבר יש בית עסק. אפשר להיכנס עם חשבון אחר ולפתוח שוב את הקישור."
)


def _refuse_account(user: User) -> None:
    """An admin never owns a business (the role would be overwritten and the
    admin locked out), and one account holds one business
    (`users.producer_id` is a single FK). Allow-list, not deny-list: only a
    consumer account is turned into an owner, so a role added later is never
    silently overwritten."""
    if user.role == "admin" or is_super_admin(user):
        raise HTTPException(status_code=403, detail=_ADMIN_ACCOUNT)
    if (
        user.producer_id is not None
        or user.is_producer
        or (user.role or "consumer") != "consumer"
    ):
        raise HTTPException(status_code=409, detail=_HAS_BUSINESS)


def _refuse_stale_session(locked: User, seen_version: int) -> None:
    """Re-run, on the LOCKED row, what `get_current_user` checked before the
    code check and the lock wait: an account blocked, unverified or signed
    out everywhere in between must not leave with a fresh owner session."""
    if locked.is_blocked:
        raise HTTPException(status_code=403, detail="חשבון חסום")
    if not locked.email_verified:
        raise HTTPException(status_code=403, detail=_EMAIL_UNVERIFIED_DETAIL)
    if (locked.token_version or 0) != seen_version:
        raise HTTPException(status_code=401, detail=SIGN_IN_OVER_DETAIL)


def _account_email(user: User) -> str:
    return (user.email or "").strip().lower()


@router.post("/email-code-existing", response_model=None)
# 5/hour per IP, the same cap as `/email-code`.
@limiter.limit("5/hour")
def send_owner_invite_code_existing(
    request: Request,
    body: OwnerInviteExistingCodeRequest,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Mail a code to the signed-in account's own address. The address is
    not an input, so there is no existence oracle to keep closed here."""
    producer = _linked_page(db, body.token)
    if producer is None:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    _refuse_account(user)

    email = _account_email(user)
    # The row records the address the code went to; `_verify_email_code`
    # compares against it, so a code minted for one account cannot be spent
    # by another account holding the same link.
    producer.owner_invite_email = email  # type: ignore[assignment]
    code = _mint_code(producer)
    business, test_cause, p_id = producer.name, bool(producer.is_test), producer.id
    db.commit()

    logger.info("owner_invite.existing_code_sent", producer_id=str(p_id))
    background_tasks.add_task(
        send_owner_invite_code_email,
        email,
        business,  # type: ignore[arg-type]
        code,
        test_cause=test_cause,
    )
    return {"detail": _CODE_SENT}


def _prove_address(
    db: Session,
    producer: Producer,
    account: User,
    body: OwnerInviteExistingAccept,
    now: datetime,
) -> None:
    """MEH-3675: a fresh Google sign-in of THIS account replaces the email
    code; anything else (no token, an old one, another identity) gets the same
    422 as a missing code. Both branches leave the PRODUCER row locked."""
    if body.google_id_token:
        if not fresh_google_signin_matches(body.google_id_token, account, now):
            # A code of its own: the page goes back to the code step on it.
            raise HTTPException(
                status_code=422,
                detail=api_error_detail("owner_invite_code_required", _NO_CODE),
            )
        lock_invite_row(db, producer)
    elif body.code:
        _verify_email_code(db, producer, _account_email(account), body.code, now)
    else:
        raise HTTPException(status_code=422, detail=_NO_CODE)


@router.post("/accept-existing", response_model=Token)
# 10 per 15 minutes, the same cap as `/accept`.
@limiter.limit("10/15 minutes")
def accept_owner_invite_existing(  # noqa: PLR0913 — FastAPI-injected parameters
    request: Request,
    response: Response,
    body: OwnerInviteExistingAccept,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> Token:
    producer = _linked_page(db, body.token)
    if producer is None:
        raise HTTPException(status_code=404, detail=_LINK_INVALID)
    _refuse_account(user)
    # MEH-3137: the same grower-line gate as `/accept`, checked before the
    # code is spent so a 422 leaves both the link and the code live.
    farmer_stamp = farmer_declaration_stamp_for_existing(
        db,
        producer,
        [c.id for c in producer.categories],
        body.farmer_declaration_accepted,
    )

    # Captured now: `populate_existing` below refreshes this same object.
    seen_version = int(user.token_version or 0)
    now = datetime.now(timezone.utc)
    # The account's row is locked BEFORE the producer's, the order of every
    # other route that takes both (claim_producer, detach_owner): the same /c/
    # link now opens here and there (MEH-4821), and two orders can deadlock.
    # Two tabs accepting two different links on this one account serialise
    # here, and the second re-reads producer_id below.
    locked = account_under_lock(db, user)
    _refuse_stale_session(locked, seen_version)
    _refuse_account(locked)

    _prove_address(db, producer, locked, body, now)
    if has_owner(db, producer.id):
        raise HTTPException(status_code=409, detail=_ALREADY_OWNED)

    # MEH-3268: a hidden page that lost its photo is held, not
    # published — the same rule as `/accept`, from the same helper.
    # Read again under the lock `_prove_address` took, as `/accept` does.
    db.refresh(producer)
    published, held_gaps = _accept_plan(db, producer)
    p_id, p_name, p_slug = producer.id, producer.name, producer.slug
    p_test = bool(producer.is_test or locked.is_test)
    p_urls = indexnow.producer_urls(producer)

    stamp = farmer_stamp | ({"status": _LIVE_STATUS} if published else {})
    claimed = _claim_invite(db, producer.id, body.token, now, stamp)  # type: ignore[arg-type]
    # MEH-4821: not an invite, so the /c/ link of a draft.
    by_claim_link = not claimed and claim_by_link(
        db, p_id, body.token, now, farmer_stamp
    )
    if not claimed and not by_claim_link:
        db.rollback()
        raise HTTPException(status_code=404, detail=_LINK_INVALID)

    locked.role = "producer"  # type: ignore[assignment]
    billing_track.owner_linked(producer)  # MEH-3180
    consent_if_ticked(db, producer, ticked=body.social_consent, source="claim")
    # MEH-4590: minted by no admin. A /c/ link always is, by one.
    p_by_itself = producer.owner_invite_created_by is None and not by_claim_link
    locked.producer_id = p_id
    # MEH-3526: an owner is no longer someone else's order staff.
    end_staff_membership(db, locked.id, str(locked.email))
    locked.is_producer = True  # type: ignore[assignment]
    # Every session issued before this moment is a consumer session; the
    # bump retires them, and the one below is the only producer session.
    locked.token_version = (locked.token_version or 0) + 1  # type: ignore[assignment]
    locked.terms_accepted_at = now  # type: ignore[assignment]
    locked.terms_version = TERMS_VERSION  # type: ignore[assignment]
    u_id, u_email = locked.id, locked.email
    db.commit()
    # MEH-3258: she now owns a business — her reviews on it and on businesses
    # sharing its categories leave the stored rating (post-commit, fail-open).
    recompute_after_owner_linked(db, u_id)

    logger.info(
        "owner_invite.accepted_existing",
        producer_id=str(p_id),
        user_id=str(u_id),
        published=published,
    )
    if by_claim_link:
        # As in `/accept`: also for a page published while the link was out.
        queue_draft_claimed(background_tasks, producer, locked)
    if page_state(producer) == "draft":
        # Still waits for the admin's approval, so no «approved» email.
        return Token(
            access_token=issue_session(
                response, locked, auth_time=signed_in_at(request)
            )
        )
    if published:
        indexnow.schedule(background_tasks, p_urls)
        # The same as `/accept` (MEH-3327): the page went live in this request.
        queue_social_post_after_commit(db, p_id)
    background_tasks.add_task(
        notify_admin_owner_invite_accepted,
        p_name,  # type: ignore[arg-type]
        u_email,  # type: ignore[arg-type]
        published,
        test_cause=p_test,
        missing=held_gaps,
    )
    if p_by_itself:
        background_tasks.add_task(
            notify_admin_shop_connected,
            p_name,  # type: ignore[arg-type]
            u_email,  # type: ignore[arg-type]
            test_cause=p_test,
        )
    # MEH-3268: that email says the page is visible, so a held page skips it.
    if not held_gaps:
        background_tasks.add_task(
            send_email,
            u_email,  # type: ignore[arg-type]
            "ברוכים הבאים למהמקור",
            _producer_approved_body(p_name, p_slug),  # type: ignore[arg-type]
            html=_producer_approved_html(p_name, p_slug),  # type: ignore[arg-type]
            test_cause=p_test,
            kind="producer_approved",
            about=cause_ref("producer", p_id),
        )

    db.refresh(locked)
    return Token(
        access_token=issue_session(response, locked, auth_time=signed_in_at(request))
    )
