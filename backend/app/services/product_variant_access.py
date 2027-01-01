# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   product_variant_access
Purpose:  The owner's product, locked for a change.
Does NOT: hold a route; routers/product_variants.py does.
Related:  backend/app/routers/product_variants.py.
History:  Moved out of routers/product_variants.py, unchanged, because other files use it too (MEH-4467).
"""

from uuid import UUID

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.catalog import Product
from app.models.models import User
from app.api_errors import api_error_detail

PRODUCT_NOT_FOUND_DETAIL = "מוצר לא נמצא"


def _writable_product(db: Session, user: User, product_id: UUID) -> Product:
    """The product, locked, when the caller owns it or is an admin; else 404.

    404 and not 403 for someone else's product, so an id is not confirmed to
    exist (the same answer own_product_or_404 gives). A draft is the admin
    import's until approved (MEH-2312), so only an admin reaches it.
    """
    product = (
        db.query(Product)
        .filter(Product.id == product_id)
        .with_for_update(of=Product)
        .first()
    )
    is_admin = user.role == "admin"
    owns = (
        product is not None
        and user.role == "producer"
        and user.producer_id is not None
        and product.producer_id == user.producer_id
        and not product.is_draft
    )
    if product is None or not (owns or is_admin):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("product_not_found", PRODUCT_NOT_FOUND_DETAIL),
        )
    return product
