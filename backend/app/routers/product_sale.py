"""
Module:   product_sale (router)
Purpose:  The owner opens, changes or ends a sale price on one of her
          products («במקום X»), and sets or removes a quantity deal
          («3 ב-100»). The prior price is never in the request.
          Also one price change for several products (product_bulk_price.py).
Touches:  products.sale_price_agorot, sale_started_at, sale_ends_at,
          price_changed_at (through services/product_sale.py);
          products.multi_buy_qty, multi_buy_price_agorot
          (services/product_multi_buy.py).
Does NOT: price an order (services/product_order_create.py::order_lines
          reads the sale through product_sale.price_agorot_now).
Related:  app/schemas/product_sale.py, app/services/product_sale.py,
          frontend/components/dashboard/ProductSaleField.jsx
History:  Sapir 26/12/2026 (Shopify ideas, items 3 and 4; card pending, MEH-0)

A file of its own because producer_me.py does not grow (code-execution §16).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.rate_limit import limiter
from app.schemas.catalog import OwnerProductOut
from app.schemas.product_bulk_price import (
    BulkPriceIn,
    BulkPricePreviewOut,
    BulkPriceSaveIn,
)
from app.schemas.product_sale import MultiBuyIn, ProductSaleIn, QtyDiscountIn
from app.services import product_bulk_price, product_multi_buy, product_sale
from app.services.owner_products import own_product_or_404

router = APIRouter(prefix="/producers/me", tags=["producer-management"])


def _locked_own_product(db: Session, user: User, product_id: UUID) -> Any:
    """Her product, locked, so two saves cannot both open a sale."""
    product = own_product_or_404(db, user.producer_id, product_id)  # type: ignore[arg-type]
    db.refresh(product, with_for_update=True)
    return product


@router.put("/products/{product_id}/sale", response_model=OwnerProductOut)
@limiter.limit("60/hour")
def put_product_sale(
    request: Request,  # required by slowapi
    product_id: UUID,
    body: ProductSaleIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Open a sale or change the running one; 409 in Hebrew when the rules
    of services/product_sale.py refuse it."""
    product = _locked_own_product(db, user, product_id)
    try:
        product_sale.set_sale(
            product, body.price_agorot, body.ends_at, percent=body.percent
        )
    except product_sale.SaleRefused as refused:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=refused.detail
        ) from refused
    db.commit()
    db.refresh(product)
    return product


@router.delete("/products/{product_id}/sale", response_model=OwnerProductOut)
@limiter.limit("60/hour")
def delete_product_sale(
    request: Request,  # required by slowapi
    product_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """End the running sale now. Nothing to end is not an error."""
    product = _locked_own_product(db, user, product_id)
    product_sale.end_sale(product)
    db.commit()
    db.refresh(product)
    return product


@router.put("/products/{product_id}/multi-buy", response_model=OwnerProductOut)
@limiter.limit("60/hour")
def put_product_multi_buy(
    request: Request,  # required by slowapi
    product_id: UUID,
    body: MultiBuyIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Set or change «3 ב-100»; 409 in Hebrew when
    services/product_multi_buy.py refuses it."""
    product = _locked_own_product(db, user, product_id)
    try:
        product_multi_buy.set_deal(product, body.qty, body.price_agorot)
    except product_multi_buy.DealRefused as refused:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=refused.detail
        ) from refused
    db.commit()
    db.refresh(product)
    return product


@router.delete("/products/{product_id}/multi-buy", response_model=OwnerProductOut)
@limiter.limit("60/hour")
def delete_product_multi_buy(
    request: Request,  # required by slowapi
    product_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Remove the deal. Nothing to remove is not an error."""
    product = _locked_own_product(db, user, product_id)
    product_multi_buy.end_deal(product)
    db.commit()
    db.refresh(product)
    return product


@router.put("/products/{product_id}/quantity-discounts", response_model=OwnerProductOut)
@limiter.limit("60/hour")
def put_product_quantity_discounts(
    request: Request,  # required by slowapi
    product_id: UUID,
    body: QtyDiscountIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Set or replace the percent steps, instead of a «3 ב-100»; 409 in
    Hebrew when services/product_multi_buy.py refuses them."""
    product = _locked_own_product(db, user, product_id)
    try:
        product_multi_buy.set_steps(product, [s.model_dump() for s in body.steps])
    except product_multi_buy.DealRefused as refused:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=refused.detail
        ) from refused
    db.commit()
    db.refresh(product)
    return product


@router.delete(
    "/products/{product_id}/quantity-discounts", response_model=OwnerProductOut
)
@limiter.limit("60/hour")
def delete_product_quantity_discounts(
    request: Request,  # required by slowapi
    product_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Remove the percent steps. Nothing to remove is not an error."""
    product = _locked_own_product(db, user, product_id)
    product_multi_buy.end_steps(product)
    db.commit()
    db.refresh(product)
    return product


# «שינוי מחיר לכמה מוצרים». Not under /products/…: that prefix takes an id.
@router.post("/product-prices/preview", response_model=BulkPricePreviewOut)
@limiter.limit("120/hour")
def preview_product_prices(
    request: Request,  # required by slowapi
    body: BulkPriceIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Each price before and after; saves nothing."""
    return product_bulk_price.preview(db, user.producer_id, body)  # type: ignore[arg-type]  # a producer account's business id; with none, no product matches and the service answers 404; mypy sees Column[UUID]


@router.put("/product-prices", response_model=list[OwnerProductOut])
@limiter.limit("60/hour")
def put_product_prices(
    request: Request,  # required by slowapi
    body: BulkPriceSaveIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The products that changed. 409 when a price is not what `seen` showed."""
    return product_bulk_price.save_prices(db, user.producer_id, body, body.seen)  # type: ignore[arg-type]  # a producer account's business id; with none, no product matches and the service answers 404; mypy sees Column[UUID]
