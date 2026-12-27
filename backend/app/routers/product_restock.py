"""
Module:   product_restock
Purpose:  «לעדכן אותי» routes (MEH-4000 follow-up, Sapir 29/11): a signed-in
          buyer asks for, or cancels, one email when a sold-out product is
          back; the business page reads which of its products she waits for.
Touches:  DB table product_restock_requests (through services/product_restock).
Does NOT: send the email: the owner's save does, through
          services/product_restock.take_due + send_back_in_stock.
Related:  app/services/product_restock.py, app/models/product_restock.py
History:  MEH-4000 follow-up (creation, 29/11/2026)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import get_current_user, require_verified_email
from app.database import get_db
from app.models.catalog import Product
from app.models.models import User
from app.models.product_restock import ProductRestockRequest
from app.rate_limit import limiter
from app.services.product_order_guards import require_product_orders_enabled
from app.schemas.product_restock import MyRestockRequestsOut
from app.services import product_restock

router = APIRouter(
    tags=["product-orders"], dependencies=[Depends(require_product_orders_enabled)]
)

NOT_FOUND_DETAIL = api_error_detail("restock_product_not_found", "מוצר לא נמצא")
IN_STOCK_DETAIL = api_error_detail(
    "restock_in_stock", "המוצר במלאי, ואפשר להזמין אותו עכשיו"
)
CAP_DETAIL = api_error_detail(
    "restock_cap",
    "אפשר לחכות לעד {max} מוצרים בבת אחת. כדי להוסיף עוד, אפשר לבטל עדכון על מוצר אחר.",
    max=product_restock.MAX_OPEN_RESTOCK_REQUESTS,
)


def _open_menu_product(db: Session, product_id: UUID) -> Product:
    product = db.get(Product, product_id)
    if product is None or not product_restock.on_open_menu(db, product):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_FOUND_DETAIL
        )
    return product


@router.get(
    "/producers/{producer_id}/restock-requests/mine",
    response_model=MyRestockRequestsOut,
)
@limiter.limit("120/minute")
def get_my_restock_requests(
    request: Request,
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """The products of this business the caller waits for (for the button's
    «נשלח לכם מייל כשיחזור» state). Only the caller's own rows."""
    return {"product_ids": product_restock.mine_for_producer(db, user.id, producer_id)}


@router.put(
    "/products/{product_id}/restock-request",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
@limiter.limit("30/hour")
def put_restock_request(
    request: Request,
    product_id: UUID,
    # Verified only (rule-5a review 30/11): the site emails this address.
    user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> Response:
    """Ask for one email when the product is back. Idempotent: asking twice
    keeps one request. 404 when the product is not on an open order menu,
    409 when it is in stock (nothing to wait for) or at the cap. 403 for an
    account whose email is not verified."""
    product = _open_menu_product(db, product_id)
    exists = (
        db.query(ProductRestockRequest.id)
        .filter(
            ProductRestockRequest.user_id == user.id,
            ProductRestockRequest.product_id == product.id,
        )
        .first()
    )
    if exists is not None:
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    if not product_restock.can_request(db, product):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=IN_STOCK_DETAIL
        )
    if (
        product_restock.open_count(db, user.id)
        >= product_restock.MAX_OPEN_RESTOCK_REQUESTS
    ):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=CAP_DETAIL)
    db.add(ProductRestockRequest(user_id=user.id, product_id=product.id))
    try:
        db.commit()
    except IntegrityError:  # a double tap raced the first insert: one row stays
        db.rollback()
        return Response(status_code=status.HTTP_204_NO_CONTENT)
    # The owner may have put it back between the check and the insert: the
    # request then goes out now instead of waiting for the next save.
    db.refresh(product)
    product_restock.take_due(db, product)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.delete(
    "/products/{product_id}/restock-request",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
@limiter.limit("30/hour")
def delete_restock_request(
    request: Request,
    product_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Response:
    """Cancel. Only the caller's own request; none left is still 204."""
    db.query(ProductRestockRequest).filter(
        ProductRestockRequest.user_id == user.id,
        ProductRestockRequest.product_id == product_id,
    ).delete(synchronize_session=False)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
