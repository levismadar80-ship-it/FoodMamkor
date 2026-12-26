# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   order_handover
Purpose:  MEH-4232 — the link to one list of orders: the owner makes, replaces
          and stops it; the pickup host or driver who holds it reads the list
          without an account.
Touches:  order_handover_links via services/order_handover.py.
Does NOT: let order staff make a link (it opens buyers' details from anywhere,
          so only the owner hands it out, like the calendar link). Does NOT
          tell an unknown link from an expired or stopped one: one 404, and
          the same 404 when ordering is off.
Related:  routers/product_order_feed.py (the same owner-only shape)
History:  MEH-4232 (creation, 22/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.config import settings
from app.database import get_db
from app.models.models import Producer, User
from app.rate_limit import limiter
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    require_product_orders_enabled,
)
from app.schemas.order_handover import (
    HandoverLinkOut,
    HandoverLinkStateOut,
    HandoverListIn,
    HandoverListOut,
    HandoverTokenIn,
)
from app.services import order_handover as service

router = APIRouter(
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

LINK_NOT_FOUND = api_error_detail("handover_link_not_found", "הקישור לרשימה לא פעיל")
LIST_EMPTY = api_error_detail(
    "handover_list_empty", "אין ברשימה הזאת הזמנות שמחכות למסירה, או שהיום שלה כבר עבר"
)
_ME = "/producers/me/orders/handover-link"


def _list_business(
    user: User = Depends(require_producer), db: Session = Depends(get_db)
) -> Producer:
    producer = db.get(Producer, user.producer_id) if user.producer_id else None
    if producer is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    return producer


@router.get(_ME, response_model=HandoverLinkStateOut)
@limiter.limit("60/minute")
def get_handover_link_state(
    request: Request,
    response: Response,
    wanted: HandoverListIn = Query(),
    producer: Producer = Depends(_list_business),
    db: Session = Depends(get_db),
) -> Any:
    """Whether this list has a live link, and until when. The link itself is
    shown only once, when it is made."""
    response.headers["Cache-Control"] = "no-store"
    link = service.live_link(db, producer, wanted)
    return {
        "active": link is not None,
        "expires_at": link.expires_at if link else None,
    }


@router.post(_ME, response_model=HandoverLinkOut)
@limiter.limit("120/hour", per_method=True)
def create_handover_link(
    request: Request,
    response: Response,
    body: HandoverListIn,
    producer: Producer = Depends(_list_business),
    db: Session = Depends(get_db),
) -> Any:
    """A new link to this list; the one before it stops working."""
    response.headers["Cache-Control"] = "no-store"
    made = service.make_link(db, producer, body)
    if made is None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=LIST_EMPTY)
    raw, expires_at = made
    return {
        "url": service.handover_url(settings.frontend_url, raw),
        "expires_at": expires_at,
    }


@router.delete(_ME, status_code=status.HTTP_204_NO_CONTENT)
@limiter.limit("120/hour", per_method=True)
def delete_handover_link(
    request: Request,
    wanted: HandoverListIn = Query(),
    producer: Producer = Depends(_list_business),
    db: Session = Depends(get_db),
) -> Response:
    service.stop_link(db, producer, wanted)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/product-orders/handover-list", response_model=HandoverListOut)
@limiter.limit("60/minute")
def read_handover_list(
    request: Request,
    response: Response,
    body: HandoverTokenIn,
    db: Session = Depends(get_db),
) -> Any:
    """The list behind a link. No login: the token is the key."""
    response.headers["Cache-Control"] = "private, no-store"
    response.headers["X-Robots-Tag"] = "noindex"
    found = service.open_list(db, body.token)
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=LINK_NOT_FOUND
        )
    return found
