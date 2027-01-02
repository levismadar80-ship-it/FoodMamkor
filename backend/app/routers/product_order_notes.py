"""
Module:   product_order_notes
Purpose:  A business's private notes (MEH-4038): one on an order
          («אלרגיה לאגוזים»), written by the owner or her order staff, and one
          on a customer («לקוחה קבועה»), written by the owner. The buyer never
          sees either.
Touches:  DB tables product_orders (owner_note) and producer_customer_notes.
          No outbound message.
Does NOT: take a business id from the request: every route works on the
          caller's own business; another business's order or customer is a
          404. Does NOT move an order's status
          (routers/product_order_business.py does). Does NOT reach a buyer
          view: services/product_order_views.business_view is the only reader
          of owner_note.
Related:  app/routers/product_order_business.py:73 (_own_order_id, the same
          access rule), app/services/product_order_customers.py (the list that
          shows the customer note), app/limits.py (MAX_CUSTOMER_NOTES)
History:  MEH-4038 (creation, 30/11/2026)
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import require_producer
from app.database import get_db
from app.limits import enforce_cap
from app.models.models import User
from app.models.product_order_notes import ProducerCustomerNote
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    require_product_orders_enabled,
)
from app.schemas.product_order_buy import BusinessOrderOut
from app.schemas.product_order_notes import CustomerNoteIn, CustomerNoteOut, OwnerNoteIn
from app.services import product_order_actions as actions
from app.services.edit_conflict import merge_whole
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_views import business_view

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

_NOTE_LIMIT = "240/hour"
NOT_A_CUSTOMER_DETAIL = "הלקוח הזה לא הזמין מכם דרך האתר"


# Declared before the `/{order_id}/…` route, though FastAPI would not confuse
# them: `customers` is not a UUID and the paths differ in their last segment.
@router.put("/customers/note", response_model=CustomerNoteOut)
@limiter.limit(_NOTE_LIMIT)
def put_customer_note(
    request: Request,
    response: Response,
    body: CustomerNoteIn,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """The owner's note on one customer. A blank note deletes it."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    producer_id = user.producer_id
    ordered = (
        db.query(ProductOrder.id)
        .filter(
            ProductOrder.producer_id == producer_id,
            # guard-ok: the phone exactly as the customer list sent it
            ProductOrder.customer_phone == body.phone,
            # A deleted account leaves orders with an empty phone: no one.
            ProductOrder.customer_phone != "",
        )
        .first()
    )
    if ordered is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NOT_A_CUSTOMER_DETAIL
        )
    row = (
        db.query(ProducerCustomerNote)
        .filter(
            ProducerCustomerNote.producer_id == producer_id,
            # guard-ok: the phone exactly as the customer list sent it
            ProducerCustomerNote.phone == body.phone,
        )
        .with_for_update()
        .first()
    )
    # Two people edit it: neither overwrites the other without knowing.
    body = merge_whole(body, {"note": row.note if row is not None else None})
    if body.note is None:
        if row is not None:
            db.delete(row)
    elif row is not None:
        row.note = body.note  # type: ignore[assignment]
    else:
        held = (
            db.query(ProducerCustomerNote)
            .filter(ProducerCustomerNote.producer_id == producer_id)
            .count()
        )
        enforce_cap(held, "customer_notes")
        db.add(
            ProducerCustomerNote(
                producer_id=producer_id, phone=body.phone, note=body.note
            )
        )
    try:
        db.commit()
    except IntegrityError:
        # MEH-4038 review: two first saves at once (a double tap, two tabs).
        # The row did not exist, so FOR UPDATE locked nothing and the unique
        # (producer, phone) refused the second insert. The other save won;
        # this one is refused like any other edit of a changed note, or
        # overwrites it when the browser sent no `seen`.
        db.rollback()
        _overwrite_customer_note(db, producer_id, body)
    response.headers["Cache-Control"] = "no-store"
    return {"phone": body.phone, "note": body.note}


def _overwrite_customer_note(
    db: Session, producer_id: Any, body: CustomerNoteIn
) -> None:
    row = (
        db.query(ProducerCustomerNote)
        .filter(
            ProducerCustomerNote.producer_id == producer_id,
            # guard-ok: the phone exactly as the customer list sent it
            ProducerCustomerNote.phone == body.phone,
        )
        .with_for_update()
        .first()
    )
    if row is not None:
        row.note = merge_whole(body, {"note": row.note}).note  # type: ignore[assignment]
        db.commit()


@router.put("/{order_id}/owner-note", response_model=BusinessOrderOut)
@limiter.limit(_NOTE_LIMIT)
def put_order_owner_note(  # noqa: PLR0913 — FastAPI dependencies, not arguments
    request: Request,
    response: Response,
    order_id: UUID,
    body: OwnerNoteIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """The private note on one order. Order staff may write it too: they are
    the ones packing it. Blank clears it."""
    # REUSES: app/routers/product_order_business.py:73 — the same visible_orders
    # rule, so a staff member reaches exactly the orders she may act on.
    order = visible_orders(
        db.query(ProductOrder).filter(ProductOrder.id == order_id), access
    ).first()
    if order is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    # The owner and her staff write here: neither overwrites the other unknowing.
    db.refresh(order, with_for_update={"of": ProductOrder})
    order.owner_note = merge_whole(body, {"note": order.owner_note}).note
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)
