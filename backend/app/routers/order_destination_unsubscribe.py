"""
Module:   order_destination_unsubscribe
Purpose:  The way out for an inbox that gets a business's order copies
          (MEH-4429): the link in the email body (the page POSTs here) and the
          RFC 8058 one-click target of the List-Unsubscribe header.
Touches:  producer_order_destinations.paused_at / pause_reason (`opted_out`).
Does NOT: log anyone in, or say whether the destination exists. Does NOT
          resume: an opt-out is final, and no route resumes a destination.
Related:  services/order_destination_outbox.py (token, email footer) ·
          frontend/app/[locale]/unsubscribe/order-copies/ (the page) ·
          routers/producer_me_weekly_summary.py (the same shape, MEH-3212).
History:  MEH-4429 (creation).
"""

from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.database import get_db
from app.rate_limit import limiter
from app.schemas.site import WeeklySummaryUnsubscribeIn as UnsubscribeIn
from app.services.order_destination_outbox import (
    ONE_CLICK_PATH,
    UNSUBSCRIBE_PATH,
    opt_out_by_token,
)

router = APIRouter(tags=["orders"])

_MAX_TOKEN = 2048  # = UnsubscribeIn.token max_length
_DONE = "הזמנות לא יישלחו עוד לכתובת הזאת."


def _opt_out(db: Session, token: str) -> dict[str, str]:
    if not opt_out_by_token(db, token):
        # Reuses the newsletter's code: the same sentence, the same key.
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
            ),
        )
    return {"detail": _DONE}


@router.post("/order-destinations/unsubscribe", status_code=200)
@limiter.limit("20/hour")
def unsubscribe_order_copies(
    request: Request, data: UnsubscribeIn, db: Session = Depends(get_db)
) -> dict[str, str]:
    """The page's POST. The token is the authorization; idempotent."""
    return _opt_out(db, data.token)


@router.post(ONE_CLICK_PATH, status_code=200)
# Mail providers POST one-click requests from shared ranges, and a 429 here is
# an unsubscribe that failed; a forged request is bounded by the signature.
@limiter.limit("300/hour")
def one_click_unsubscribe_order_copies(
    request: Request,
    token: str = Query(..., min_length=1, max_length=_MAX_TOKEN),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """RFC 8058: only a POST changes anything; a scanner's GET does not."""
    return _opt_out(db, token)


@router.get(ONE_CLICK_PATH, status_code=303)
@limiter.limit("60/hour")
def one_click_landing_order_copies(
    request: Request, token: str = ""
) -> RedirectResponse:
    """A client that opens the header's URL lands on the email link's page,
    which POSTs on its own. Always our own page; the token is only quoted."""
    base = settings.frontend_url.rstrip("/")
    query = urlencode({"token": token[:_MAX_TOKEN]})
    return RedirectResponse(f"{base}{UNSUBSCRIBE_PATH}?{query}", status_code=303)
