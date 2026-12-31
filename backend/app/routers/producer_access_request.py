"""
Module:   producer_access_request
Purpose:  POST /producer-access-request — «בקשת גישה» on the sign-up warning:
          email the owner of the page the warning named (MEH-4096), or the
          admin when that page has no account yet (MEH-4590).
          POST /producers/{id}/ownership-request — «העסק שלכם? לניהול החנות»
          on a live page that no account owns: a code or a link to its saved
          contact (access_request.start_handover, a test shop only for now),
          or the admin. …/ownership-request/code swaps the code for the link.
Touches:  producers + users (read, through business_identity.signup_match);
          one admin_settings row per business and one email
          (services/access_request.py).
Does NOT: let the sign-up button choose a business: that page is found again
          from the typed phone, exactly as POST /producer-identity-check finds
          it. The page's own link names its business in the path, and is
          refused unless its page offers the link now (public, no owner, a
          saved phone or email).
          DO NOT return the owner's address or whether this person asked
          before — MEH-328: the answer is `{sent}` and nothing else.
          Grant anything: the owner adds her to the team herself.
Related:  routers/producer_identity_check.py (the warning, same match) ·
          services/access_request.py · components/RegisterIdentityCheck.jsx.
History:  MEH-4096 (creation, 01/12/2026) · MEH-4590 (a page with no account;
          the link on the page itself, 31/12/2026).
"""

from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional
from app.database import get_db
from app.models import Producer, User
from app.rate_limit import limiter
from app.schemas.identity_check import (
    AccessRequestIn,
    AccessRequestOut,
    OwnershipCodeIn,
    OwnershipCodeOut,
    OwnershipRequestIn,
    OwnershipRequestOut,
)
from app.services.access_request import (
    FROM_PAGE,
    can_request_ownership,
    finish_handover,
    request_access,
    start_handover,
)
from app.services.human_check import require_human  # MEH-4467
from app.services.business_identity import IdentityMatch, signup_match
from app.services.claim_phone_code import PHONE_CODE_WRONG
from app.services.producer_listing import is_business_row
from app.services.product_order_menu import is_test_run
from app.services.producer_queries import business_not_found

router = APIRouter(tags=["producers"])


def _mail_the_request(
    db: Session, match: IdentityMatch, body: OwnershipRequestIn, user: "User | None"
) -> AccessRequestOut:
    # A signed-in user is named by her own address once it is verified; the
    # typed one is only a claim, and the email says so.
    email = str(body.email)
    if user is not None and user.email_verified:
        email = str(user.email)
    sent = request_access(
        db,
        match,
        name=body.name,
        email=email,
        requester_is_test=bool(getattr(user, "is_test", False)),
    )
    return AccessRequestOut(sent=sent)


@router.post("/producer-access-request", response_model=AccessRequestOut)
# Each call can email a stranger: a few a person, and the service caps each
# business at PER_BUSINESS_PER_DAY however many addresses ask.
@limiter.limit("3/hour")
@limiter.limit("10/day")
def producer_access_request(
    request: Request,
    body: AccessRequestIn,
    current_user: "User | None" = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> AccessRequestOut:
    require_human(request, "access_request")
    match = signup_match(db, body.phone, current_user)
    if match is None:
        return AccessRequestOut(sent=False)
    return _mail_the_request(db, match, body, current_user)


def _asked_for_shop(db: Session, producer_id: UUID, user: "User | None") -> Producer:
    """The shop in the path, or 404 when this visitor cannot see its page."""
    producer = (
        db.query(Producer)
        .filter(Producer.id == producer_id, Producer.kind == "producer")
        .first()
    )
    if not is_business_row(producer) and not is_test_run(producer, user):
        raise business_not_found()
    return cast(Producer, producer)


@router.post(
    "/producers/{producer_id}/ownership-request", response_model=OwnershipRequestOut
)
@limiter.limit("3/hour")
@limiter.limit("10/day")
def ownership_request(
    request: Request,
    producer_id: UUID,
    body: OwnershipRequestIn,
    current_user: "User | None" = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> OwnershipRequestOut:
    require_human(request, "access_request")
    producer = _asked_for_shop(db, producer_id, current_user)
    # Checked now, not when the page was drawn: a page cached before its owner
    # came must not write to her. DO NOT pass her on to request_access.
    if not can_request_ownership(db, producer, current_user):
        return OwnershipRequestOut(sent=False)
    match = IdentityMatch(
        producer_id=producer.id,  # type: ignore[arg-type]
        name=str(producer.name or ""),
        status=str(producer.status),
        owner_email=None,
        reasons=[FROM_PAGE],
    )
    step = start_handover(db, producer)
    if step is not None:
        return OwnershipRequestOut(sent=True, next=step)
    asked = _mail_the_request(db, match, body, current_user)
    return OwnershipRequestOut(sent=asked.sent)


@router.post(
    "/producers/{producer_id}/ownership-request/code", response_model=OwnershipCodeOut
)
# The code itself takes 5 tries (claim_phone_code); this bounds the asking.
@limiter.limit("10/15 minutes")
def ownership_code(  # noqa: PLR0913 — FastAPI-injected parameters, none droppable
    request: Request,
    response: Response,
    producer_id: UUID,
    body: OwnershipCodeIn,
    current_user: "User | None" = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> OwnershipCodeOut:
    """The code that reached the shop's saved phone, for the owner invite."""
    producer = _asked_for_shop(db, producer_id, current_user)
    token = finish_handover(db, producer, body.code, body.name)
    if token is None:
        raise HTTPException(status_code=422, detail=PHONE_CODE_WRONG)
    # DO NOT log the token or let a cache keep it: it opens the shop.
    response.headers["Cache-Control"] = "no-store"
    return OwnershipCodeOut(token=token)
