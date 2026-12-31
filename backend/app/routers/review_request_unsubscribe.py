# guard-ok: new module, passes mypy --strict; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   review_request_unsubscribe
Purpose:  The way out of the «איך היה?» email (MEH-4069): the link in its body
          (the page POSTs here) and the RFC 8058 one-click target of its
          List-Unsubscribe header.
Touches:  review_request_stops (through services/review_request_stop).
Does NOT: log anyone in, or say whether the address has an account.
Related:  services/review_request_stop.py ·
          frontend/app/[locale]/unsubscribe/review-requests/ (the page) ·
          order_destination_unsubscribe.py (the same shape, MEH-4429).
History:  MEH-4069 (creation)
"""

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.database import get_db
from app.rate_limit import limiter
from app.schemas.site import WeeklySummaryUnsubscribeIn as UnsubscribeIn
from app.services.email_link_token import token_page
from app.services.review_request_stop import (
    ONE_CLICK_PATH,
    UNSUBSCRIBE_PATH,
    stop_by_token,
)

router = APIRouter(tags=["reviews"])

_MAX_TOKEN = 2048  # = UnsubscribeIn.token max_length
_DONE = "לא נשלח עוד מיילים שמבקשים ביקורת."


def _stop(db: Session, token: str) -> dict[str, str]:
    if not stop_by_token(db, token):
        # Reuses the newsletter's code: the same sentence, the same key.
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
            ),
        )
    return {"detail": _DONE}


@router.post("/review-requests/unsubscribe", status_code=200)
@limiter.limit("20/hour")
def unsubscribe_review_requests(
    request: Request, data: UnsubscribeIn, db: Session = Depends(get_db)
) -> dict[str, str]:
    """The page's POST. The token is the authorization; idempotent."""
    return _stop(db, data.token)


@router.post(ONE_CLICK_PATH, status_code=200)
# Mail providers POST one-click requests from shared ranges, and a 429 here is
# an unsubscribe that failed; a forged request is bounded by the signature.
@limiter.limit("300/hour")
def one_click_unsubscribe_review_requests(
    request: Request,
    token: str = Query(..., min_length=1, max_length=_MAX_TOKEN),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """RFC 8058: only a POST changes anything; a scanner's GET does not."""
    return _stop(db, token)


@router.get(ONE_CLICK_PATH, status_code=303)
@limiter.limit("60/hour")
def one_click_landing_review_requests(
    request: Request, token: str = ""
) -> RedirectResponse:
    """A client that opens the header's URL lands on the email link's page,
    which POSTs on its own. Always our own page; the token is only quoted."""
    return RedirectResponse(
        token_page(UNSUBSCRIBE_PATH, token[:_MAX_TOKEN]), status_code=303
    )
