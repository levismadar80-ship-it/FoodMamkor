"""
Module:   owner_email_unsubscribe
Purpose:  The target of every «להפסקת…» link in a non-transactional email to a
          business: stops that one category for that one business, from the
          email, without logging in. Also the RFC 8058 one-click target of
          the List-Unsubscribe header the same emails carry.
Touches:  producers.email_opt_outs (weekly_summary_opt_out for «summaries»).
Does NOT: decide what is sent (services/owner_email_prefs.py and the three
          senders), or replace the weekly summary's own routes
          (routers/marketing.py, routers/producer_me_weekly_summary.py), which
          keep working for links already in inboxes.
Related:  frontend/app/[locale]/unsubscribe/owner/ (the landing page that
          POSTs here); tests/test_owner_email_prefs.py.
History:  created 10/12/2026 (notifications audit; card pending, Linear limit).
"""

from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.database import get_db
from app.models import Producer
from app.rate_limit import limiter
from app.schemas.site import WeeklySummaryUnsubscribeIn
from app.services.owner_email_prefs import (
    ONE_CLICK_PATH,
    UNSUBSCRIBE_PATH,
    decode_token,
    opt_out,
)

router = APIRouter(tags=["marketing"])

_MAX_TOKEN = 2048  # = WeeklySummaryUnsubscribeIn.token max_length
_DONE = "לא נשלח עוד מיילים מהסוג הזה."


def _stop_category(token: str, db: Session) -> dict[str, str]:
    # REUSES: routers/producer_me_weekly_summary.py one_click_unsubscribe —
    # the token is the authorization, idempotent 200, a gentle 400, and the
    # answer never reveals whether the business exists.
    decoded = decode_token(token)
    if decoded is None:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
            ),
        )
    producer_id, kind = decoded
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is not None and opt_out(producer, kind):
        db.commit()
    return {"detail": _DONE, "kind": kind}


@router.post("/owner-emails/unsubscribe", status_code=200)
@limiter.limit("20/hour")
def unsubscribe_owner_email(
    request: Request,
    data: WeeklySummaryUnsubscribeIn,
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """The link in the email body (the landing page POSTs on load)."""
    return _stop_category(data.token, db)


@router.post(ONE_CLICK_PATH, status_code=200)
# Higher than the body link's 20/hour: mail providers POST one-click requests
# from shared egress ranges (same reasoning as the weekly summary's).
@limiter.limit("300/hour")
def one_click_owner_email(
    request: Request,
    token: str = Query(..., min_length=1, max_length=_MAX_TOKEN),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """RFC 8058: only a POST changes anything; a prefetching scanner's GET
    lands on the redirect below."""
    return _stop_category(token, db)


@router.get(ONE_CLICK_PATH, status_code=303)
@limiter.limit("60/hour")
def one_click_owner_email_landing(
    request: Request, token: str = ""
) -> RedirectResponse:
    """A client that opens the header's URL lands on the page the body link
    opens. Changes nothing; the target is always our own page."""
    base = settings.frontend_url.rstrip("/")
    query = urlencode({"token": token[:_MAX_TOKEN]})
    return RedirectResponse(f"{base}{UNSUBSCRIBE_PATH}?{query}", status_code=303)
