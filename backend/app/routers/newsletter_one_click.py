"""
Module:   newsletter_one_click
Purpose:  The RFC 8058 one-click target of the List-Unsubscribe header in the
          holiday campaign and the newsletter welcome (MEH-4210): a mail client's own
          «unsubscribe» button removes the address with no page in between.
Touches:  newsletter_subscribers (delete), the Resend audience via
          services/newsletter_sync.sync_unsubscribe.
Does NOT: own the link in the email body — that is the page
          /newsletter/unsubscribe, which POSTs to routers/marketing.py
          unsubscribe_newsletter. Does NOT send anything.
Related:  app/services/holiday_campaigns.py campaign_unsubscribe_headers,
          app/routers/producer_me_weekly_summary.py one_click_unsubscribe
          (the same shape for the weekly summary).
History:  MEH-4210 (creation, 04/12/2026)
"""

from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.config import settings
from app.database import get_db
from app.models.engagement import NewsletterSubscriber
from app.rate_limit import limiter
from app.routers.marketing import decode_unsubscribe_token
from app.services.holiday_campaigns import ONE_CLICK_PATH
from app.services.newsletter_sync import sync_unsubscribe
from app.services.signup_race import canonical_email

router = APIRouter(tags=["marketing"])

_MAX_TOKEN = 2048


@router.post(ONE_CLICK_PATH, status_code=200)
# REUSES: routers/producer_me_weekly_summary.py one_click_unsubscribe — mail
# providers POST from shared ranges, so the limit is higher than the body
# link's 20/hour; the signed token is the authorization.
@limiter.limit("300/hour")
def newsletter_one_click_unsubscribe(
    request: Request,
    background_tasks: BackgroundTasks,
    token: str = Query(..., min_length=1, max_length=_MAX_TOKEN),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """The mail client POSTs `List-Unsubscribe=One-Click` here. Idempotent,
    never says whether the address existed. The form body is not read."""
    # REUSES: routers/marketing.py unsubscribe_newsletter — same token, same
    # delete, same audience sync.
    email = decode_unsubscribe_token(token)
    if not email:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
            ),
        )
    address = canonical_email(email)
    (
        db.query(NewsletterSubscriber)
        .filter(NewsletterSubscriber.email == address)
        .delete(synchronize_session=False)
    )
    db.commit()
    background_tasks.add_task(sync_unsubscribe, address)
    return {"detail": "הוסרת מרשימת התפוצה."}


@router.get(ONE_CLICK_PATH, status_code=303)
@limiter.limit("60/hour")
def newsletter_one_click_landing(request: Request, token: str = "") -> RedirectResponse:
    """A client that opens the header's URL instead of POSTing lands on the
    page the body link opens. This GET changes nothing; the target is always
    our own page."""
    base = settings.frontend_url.rstrip("/")
    query = urlencode({"token": token[:_MAX_TOKEN]})
    return RedirectResponse(f"{base}/newsletter/unsubscribe?{query}", status_code=303)
