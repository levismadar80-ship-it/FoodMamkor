"""
Module:   producer_identity_check
Purpose:  Tell the sign-up form, before the business is created, that this
          business already has a page on Mehamakor, and (masked) which account
          holds it, so a staff member or a second owner logs in to it instead
          of opening a second business (MEH-3884, Farmerim 26/11).
Touches:  producers + users (read only, services/business_identity.py).
Does NOT: block registration (the form decides; the server still creates
          the business if she goes on, and the admin hears about the pair),
          compare names (producer_name_check.py does, for live pages), or
          take an email from the body.
          DO NOT read an email from the body — MEH-328: an anonymous
          «is this email a business account?» oracle is exactly what the
          register route's anti-enumeration answer exists to prevent. A
          signed-in user's OWN email and phone are used only once VERIFIED:
          anyone can sign up unverified, so an unverified address is as
          good as a body field (security review, 26/11).
          DO NOT match owners' account phones here, signed in or not — they
          are never published, and any visitor can get a token. The admin
          email (queue_identity_alerts) still compares them, server side.
Related:  routers/producer_name_check.py (same shape: anonymous, rate-limited,
          read-only) · components/RegisterIdentityCheck.jsx (the caller).
History:  MEH-3884 (creation; verified-only own email/phone and no account
          phones after the /security-review, 26/11). MEH-4096 (the matching
          moved to business_identity.signup_match, shared with the
          request-access button).
"""

from fastapi import APIRouter, Depends, Request
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas.identity_check import (
    IdentityCheckIn,
    IdentityCheckMatch,
    IdentityCheckOut,
)
from app.services.human_check import require_human  # MEH-4467
from app.services.business_identity import mask_email, signup_match

router = APIRouter(tags=["producers"])


@router.post("/producer-identity-check", response_model=IdentityCheckOut)
# One call per «המשך» on the details step; 10/minute leaves room for typo
# corrections and keeps phone-by-phone probing slow.
@limiter.limit("10/minute")
@limiter.limit("60/hour")
def producer_identity_check(
    request: Request,
    body: IdentityCheckIn,
    current_user: "User | None" = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> IdentityCheckOut:
    require_human(request, "identity_check")
    best = signup_match(db, body.phone, current_user)
    if best is None:
        return IdentityCheckOut(match=None)
    return IdentityCheckOut(
        match=IdentityCheckMatch(owner_email=mask_email(best.owner_email))
    )
