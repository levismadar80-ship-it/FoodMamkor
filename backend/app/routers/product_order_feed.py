# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_feed
Purpose:  MEH-3962 — the owner's private calendar link: make it, replace it,
          turn it off (owner only), and the feed itself (public, opened by
          the token in the link, as Google Calendar's «secret address»).
Touches:  producer_order_feeds via services/product_order_feed.py.
Does NOT: let order staff make or see the link: it opens the business's
          orders from anywhere, so only the owner hands it out, like «הלקוחות
          שלכם». Does NOT answer an unknown token with anything but 404, and
          the same 404 when ordering is off.
Related:  routers/product_order_month_report.py (the same owner-only shape)
History:  MEH-3962 (creation, 09/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.config import settings
from app.database import get_db
from app.models.models import Producer, User
from app.models.product_order_feeds import ProducerOrderFeed
from app.rate_limit import limiter
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    require_product_orders_enabled,
)
from app.schemas.product_order_feed import OrderFeedLinkOut, OrderFeedStateOut
from app.services.product_order_feed import (
    build_calendar,
    drop_feed,
    feed_for_token,
    feed_url,
    make_feed,
)

router = APIRouter(
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

FEED_NOT_FOUND = api_error_detail("orders_feed_not_found", "הקישור ליומן לא פעיל")
CALENDAR_NAME = "הזמנות · {business}"
_ME = "/producers/me/orders-calendar"


def _owner_business_id(user: User) -> Any:
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return user.producer_id


@router.get(_ME, response_model=OrderFeedStateOut)
@limiter.limit("60/minute")
def get_feed_state(
    request: Request,
    response: Response,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Whether the business has a live link. The link itself is shown only
    once, when it is made: only its hash is kept."""
    row = db.get(ProducerOrderFeed, _owner_business_id(user))
    response.headers["Cache-Control"] = "no-store"
    return {"active": row is not None, "created_at": row.created_at if row else None}


@router.post(_ME, response_model=OrderFeedLinkOut)
# per_method: the limiter keys by path, so without it «make» and «stop» on the
# same path shared one 10/hour budget (5 of each, found by spec 74's burn-in).
@limiter.limit("10/hour", per_method=True)
def create_feed(
    request: Request,
    response: Response,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """A new link; the one before it stops working."""
    raw = make_feed(db, _owner_business_id(user))
    response.headers["Cache-Control"] = "no-store"
    return {"url": feed_url(settings.frontend_url, raw)}


@router.delete(_ME, status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("10/hour", per_method=True)
def delete_feed(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Response:
    drop_feed(db, _owner_business_id(user))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# HEAD too: some calendar apps check the address with HEAD before they subscribe.
MAX_TOKEN = 200


@router.api_route(
    "/calendar/orders/{token}.ics", methods=["GET", "HEAD"], include_in_schema=False
)
@limiter.limit("60/minute")
def get_feed(
    request: Request,
    token: str,
    db: Session = Depends(get_db),
) -> Response:
    """The feed a calendar app reads. No login: the token is the key."""
    # A real token is 43 characters; anything far longer is not one of ours.
    row = feed_for_token(db, token) if len(token) <= MAX_TOKEN else None
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=FEED_NOT_FOUND
        )
    business = db.get(Producer, row.producer_id)
    name = CALENDAR_NAME.format(business=str(business.name) if business else "")
    body = build_calendar(db, row.producer_id, name)
    return Response(
        content=body,
        media_type="text/calendar; charset=utf-8",
        headers={
            "Cache-Control": "private, no-store",
            "X-Robots-Tag": "noindex",
            "Referrer-Policy": "no-referrer",
        },
    )
