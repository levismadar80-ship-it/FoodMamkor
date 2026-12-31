"""
Module:   producer_access_request
Purpose:  POST /producer-access-request — «בקשת גישה» on the sign-up warning:
          email the owner of the page the warning named (MEH-4096), or the
          admin when that page has no account yet (MEH-4590).
Touches:  producers + users (read, through business_identity.signup_match);
          one admin_settings row per business and one email
          (services/access_request.py).
Does NOT: take a business id from the body. The page is found again from the
          typed phone, exactly as POST /producer-identity-check finds it, so
          the button cannot be aimed at any other business.
          DO NOT return the owner's address or whether this person asked
          before — MEH-328: the answer is `{sent}` and nothing else.
          Grant anything: the owner adds her to the team herself.
Related:  routers/producer_identity_check.py (the warning, same match) ·
          services/access_request.py · components/RegisterIdentityCheck.jsx.
History:  MEH-4096 (creation, 01/12/2026) · MEH-4590 (a page with no account).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.identity_check import AccessRequestIn, AccessRequestOut
from app.services.access_request import request_access
from app.services.human_check import require_human  # MEH-4467
from app.services.business_identity import signup_match

router = APIRouter(tags=["producers"])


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
    # A signed-in user is named by her own address once it is verified; the
    # typed one is only a claim, and the email says so to the owner.
    email = str(body.email)
    if current_user is not None and current_user.email_verified:
        email = str(current_user.email)
    sent = request_access(
        db,
        match,
        name=body.name,
        email=email,
        requester_is_test=bool(getattr(current_user, "is_test", False)),
    )
    return AccessRequestOut(sent=sent)
