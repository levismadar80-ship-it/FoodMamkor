# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   product_order_month_report
Purpose:  MEH-3962 — GET /producers/me/product-orders/month?month=YYYY-MM:
          «סיכום החודש» and the payments for the accountant's file.
Touches:  reads only, via services/product_order_month.py.
Does NOT: let order staff in. The month holds the owner's cost and «נשאר
          לכם», which staff never see (E2), so the route takes the owner
          (require_producer), like «הלקוחות שלכם». Does NOT take a business
          id from the request: it is always the caller's own.
Related:  routers/product_order_business.py:147 (list_business_customers,
          the same owner-only shape)
History:  MEH-3962 (creation, 09/12/2026)
"""

from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.rate_limit import limiter
from app.routers.product_orders import (
    NO_BUSINESS_DETAIL,
    require_product_orders_enabled,
)
from app.schemas.product_order_month_report import OrdersMonthOut
from app.services.billing_summary import Month
from app.services.product_order_month_report import month_report

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

MONTH_DETAIL = api_error_detail("orders_month_invalid", "חודש לא תקין")


@router.get("/month", response_model=OrdersMonthOut)
@limiter.limit("30/minute")
def get_orders_month(
    request: Request,
    response: Response,
    month: str = Query(..., max_length=7),
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The owner's month: how many orders, their sum, what was received,
    the cost and what is left, and each payment recorded that month."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    try:
        picked = Month.parse(month)
    except ValueError:
        raise HTTPException(status_code=422, detail=MONTH_DETAIL) from None
    response.headers["Cache-Control"] = "no-store"
    return month_report(db, user.producer_id, picked)  # type: ignore[arg-type]
