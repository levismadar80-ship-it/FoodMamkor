"""
Module:   saved_carts
Purpose:  A signed-in buyer's cart mirror and her cart-reminder consent
          (Refs MEH-4069): the page writes each change of her cart here, she
          turns the reminder on in the order sheet or in settings, and the
          email's link (and its one-click header) turns it off.
Touches:  DB tables saved_carts, cart_reminder_consents (through
          services/cart_reminder).
Does NOT: send anything (services/cart_reminder_job.py runs the reminder),
          or log anyone in from an email link: the token is the authority,
          and it can only turn the reminder off.
Related:  app/services/cart_reminder.py,
          frontend/lib/saved-cart-server.js (the page's writes),
          frontend/app/[locale]/unsubscribe/cart-reminders/ (the email's page)
History:  Refs MEH-4069 (creation, 14/12/2026)
"""

from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user, require_verified_email
from app.config import settings
from app.database import get_db
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.schemas.saved_carts import (
    CartReminderOut,
    CartReminderUnsubscribeIn,
    SavedCartIn,
)
from app.services import cart_reminder
from app.services.indexnow import is_public_business
from app.services.product_order_menu import takes_site_orders

router = APIRouter(tags=["saved-carts"])

CAP_DETAIL = api_error_detail(
    "saved_carts_cap",
    "אפשר לשמור עגלות אצל {max} בתי עסק לכל היותר. כדי להוסיף עוד, רוקנו עגלה אחרת.",
    max=cart_reminder.MAX_SAVED_CARTS_PER_USER,
)
CLOSED_DETAIL = api_error_detail(
    "saved_cart_business_closed", "בית העסק לא מקבל הזמנות באתר"
)
WORDING_CHANGED_DETAIL = api_error_detail(
    "consent_wording_changed",
    "הנוסח השתנה מאז שהעמוד נפתח. רעננו אותו וסמנו שוב.",
)
_DONE = "לא נשלח עוד מיילי פרסומת על הזמנות שלא נשלחו."
_MAX_TOKEN = 2048


@router.put(
    "/users/me/saved-carts/{producer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
# Every +/- of the cart writes here (the page debounces); a long order is
# dozens of taps.
@limiter.limit("240/hour")
def put_saved_cart(
    request: Request,
    producer_id: UUID,
    data: SavedCartIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Her cart at this business, replacing what was there; an empty cart
    deletes it. 404 unless the business is live and takes orders here (a
    draft's id is not confirmed), 409 at the cap. Kept only with her
    consent (services/cart_reminder.save)."""
    producer = db.get(Producer, producer_id)
    if not is_public_business(producer) or not takes_site_orders(db, producer):
        raise HTTPException(status_code=404, detail=CLOSED_DETAIL)
    if not cart_reminder.save(db, user.id, producer_id, data.picks):
        raise HTTPException(status_code=409, detail=CAP_DETAIL)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/users/me/saved-carts/{producer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
@limiter.limit("240/hour")
def delete_saved_cart(
    request: Request,
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """The order was sent or the cart emptied. Idempotent."""
    cart_reminder.forget(db, user.id, producer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/users/me/cart-reminder", response_model=CartReminderOut)
@limiter.limit("120/minute")
def get_cart_reminder(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartReminderOut:
    return CartReminderOut(on=cart_reminder.has_consent(db, user.id))


@router.put("/users/me/cart-reminder", response_model=CartReminderOut)
@limiter.limit("30/hour")
def put_cart_reminder(
    request: Request,
    # The key of the wording the page showed her (it renders and sends the same
    # build's key): a tab opened before a wording change must not be recorded
    # as consent to the new one.
    wording: str = Query(max_length=60),
    # Verified only: the reminder goes to this address.
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> CartReminderOut:
    """She ticked the box. Idempotent while on; the consent's time is kept."""
    source = cart_reminder.consent_source(wording)
    if source is None:
        raise HTTPException(status_code=409, detail=WORDING_CHANGED_DETAIL)
    cart_reminder.give_consent(db, user.id, source)
    return CartReminderOut(on=True)


@router.delete("/users/me/cart-reminder", response_model=CartReminderOut)
@limiter.limit("30/hour")
def delete_cart_reminder(
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CartReminderOut:
    cart_reminder.withdraw_consent(db, user.id)
    return CartReminderOut(on=False)


def _withdraw_or_400(db: Session, token: str) -> dict[str, str]:
    if not cart_reminder.withdraw_by_token(db, token):
        # Reuses the newsletter's code: the same sentence, the same key.
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
            ),
        )
    return {"detail": _DONE}


@router.post("/cart-reminders/unsubscribe", status_code=200)
@limiter.limit("20/hour")
def unsubscribe_cart_reminders(
    request: Request, data: CartReminderUnsubscribeIn, db: Session = Depends(get_db)
) -> dict[str, str]:
    """The email page's POST. The token is the authorization; idempotent."""
    return _withdraw_or_400(db, data.token)


@router.post(cart_reminder.ONE_CLICK_PATH, status_code=200)
# REUSES: routers/order_destination_unsubscribe.py — mail providers POST from
# shared ranges, and a 429 here is an unsubscribe that failed.
@limiter.limit("300/hour")
def one_click_unsubscribe_cart_reminders(
    request: Request,
    token: str = Query(..., min_length=1, max_length=_MAX_TOKEN),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """RFC 8058: only a POST changes anything; a scanner's GET does not."""
    return _withdraw_or_400(db, token)


@router.get(cart_reminder.ONE_CLICK_PATH, status_code=303)
@limiter.limit("60/hour")
def one_click_landing_cart_reminders(
    request: Request, token: str = ""
) -> RedirectResponse:
    """A client that opens the header's URL lands on the email link's page,
    which POSTs on its own. Always our own page; the token is only quoted."""
    base = settings.frontend_url.rstrip("/")
    query = urlencode({"token": token[:_MAX_TOKEN]})
    return RedirectResponse(
        f"{base}{cart_reminder.UNSUBSCRIBE_PATH}?{query}", status_code=303
    )
