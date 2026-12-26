# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   order_scope
Purpose:  Which of a business's orders one helper gets: every order, one
          pickup point's, or only those sent to the customer. The one rule
          behind what order staff see, what they are alerted about, what they
          may hand over, and which copies a WhatsApp or email address gets.
Touches:  producer_staff and producer_order_destinations (`orders_scope`,
          `pickup_location_id`), through the row it is given.
Does NOT: decide who is staff (services/order_access.py) or whether an address
          confirmed (services/order_destination_outbox.py). The owner is never
          narrowed: her scope is ALL_ORDERS.
Related:  services/order_access.py, services/business_push.py,
          services/order_destination_outbox.py, services/prep_other_tools.py,
          frontend/lib/order-scope.js (the same three choices on screen).
History:  MEH-4467 (creation; Sapir 26/12/2026: a branch gets its own orders).
"""

from dataclasses import dataclass
from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import false
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.models import ProducerLocation
from app.models.order_destinations import ProducerOrderDestination
from app.models.product_orders import ProductOrder

POINT_NOT_FOUND_DETAIL = api_error_detail(
    "pickup_point_not_found", "נקודת האיסוף לא נמצאה"
)


@dataclass(frozen=True)
class OrderScope:
    """`kind` is one of ORDER_SCOPES; `point_id` only with «point». A «point»
    with no id (the point was deleted) gets nothing: it never widens to every
    order by itself, the owner chooses again."""

    kind: str = "all"
    point_id: UUID | None = None

    def covers(self, fulfilment: str, point_id: Any) -> bool:
        if self.kind == "all":
            return True
        if self.kind == "deliveries":
            return fulfilment != "pickup"
        return self.point_id is not None and point_id == self.point_id

    def covers_order(self, order: ProductOrder) -> bool:
        return self.covers(str(order.fulfilment), order.pickup_location_id)

    def covers_pickup_at(self, point_id: Any) -> bool:
        """A surprise bag or a group buy: always collected, at one point."""
        return self.covers("pickup", point_id)

    def narrow(self, query: Any) -> Any:
        """`covers_order` as a filter on a query over product_orders."""
        if self.kind == "all":
            return query
        if self.kind == "deliveries":
            return query.filter(ProductOrder.fulfilment != "pickup")
        if self.point_id is None:
            # `column == None` is written IS NULL: it would match every delivery.
            return query.filter(false())
        return query.filter(ProductOrder.pickup_location_id == self.point_id)


ALL_ORDERS = OrderScope()


def scope_of(row: Any) -> OrderScope:
    """The scope stored on a staff or a destination row. A destination saved
    before `orders_scope` existed carries only its point."""
    if row.pickup_location_id is not None:
        return OrderScope("point", row.pickup_location_id)
    return OrderScope(str(row.orders_scope or "all"))


def set_scope(db: Session, producer_id: Any, row: Any, choice: Any) -> None:
    """Write the owner's choice (a request body with `OrdersScopeIn`'s fields)
    on `row`; the caller commits. The kind left out means «point» when a point
    came with it, else every order."""
    point_id = choice.pickup_location_id
    kind = choice.orders_scope or ("point" if point_id is not None else "all")
    if kind == "point":
        # The pickup point must be this business's own (IDOR); a missing id
        # finds no row and is the same 404.
        owned = (
            db.query(ProducerLocation.id)
            .filter(
                ProducerLocation.id == point_id,
                ProducerLocation.producer_id == producer_id,
            )
            .first()
        )
        if owned is None:
            raise HTTPException(status_code=404, detail=POINT_NOT_FOUND_DETAIL)
    row.orders_scope = kind
    row.pickup_location_id = point_id if kind == "point" else None


def change_scope(db: Session, producer_id: Any, row: Any, choice: Any) -> None:
    """`set_scope` for a change that may leave the choice out (only the timing
    of a copy changed): then the saved one stays, and never widens to all."""
    if choice.orders_scope is not None or choice.pickup_location_id is not None:
        set_scope(db, producer_id, row, choice)


def forget_point(db: Session, point_id: Any) -> None:
    """The owner deletes a pickup point: an address set to it stays and gets
    nothing until she chooses again, like staff. The foreign key alone would
    delete the address, and with it a request to stop. The caller commits."""
    db.query(ProducerOrderDestination).filter(
        ProducerOrderDestination.pickup_location_id == point_id
    ).update(
        {"orders_scope": "point", "pickup_location_id": None},
        synchronize_session=False,
    )
