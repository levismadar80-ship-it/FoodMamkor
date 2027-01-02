# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   order_business_reads
Purpose:  Find an order that belongs to the owner's business.
Does NOT: hold a route; routers/product_order_business.py does.
Related:  backend/app/routers/product_order_business.py.
History:  Moved out of routers/product_order_business.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any
from uuid import UUID

from fastapi import HTTPException, Response, status
from sqlalchemy.orm import Session

from app.models.product_orders import ProductOrder
from app.services import product_order_actions as actions
from app.services.order_access import OrderAccess, visible_orders
from app.services.product_order_views import business_view


def _own_order_id(db: Session, order_id: UUID, access: OrderAccess) -> Any:
    """The id, once it is known to be an order the caller may handle.

    MEH-3526: for a staff member that is an order of their business that is
    open or closed in the last 7 days; anything else is the same 404.
    """
    found = visible_orders(
        db.query(ProductOrder.id).filter(ProductOrder.id == order_id), access
    ).first()
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    return found[0]


def _done(
    db: Session, response: Response, order: ProductOrder, access: OrderAccess
) -> dict[str, Any]:
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)
