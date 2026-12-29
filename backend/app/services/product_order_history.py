"""
Module:   product_order_history
Purpose:  «היסטוריית ההזמנה» — one order's status changes, oldest first, with
          who made each one, for the business's order card.
Touches:  DB read only (product_order_events, users).
Does NOT: check that the caller may see the order — the router does that
          (product_order_business._own_order_id). Does NOT name a buyer or an
          admin: only the business's own people (owner or staff) get a first
          name; the card shows the rest by kind.
Related:  app/models/product_orders.py (ProductOrderEvent),
          app/services/product_order_state.py (where the rows are written)
History:  MEH-4033 (creation)
"""

from typing import Any

from sqlalchemy.orm import Session

from app.models.models import User
from app.models.product_orders import ProductOrderEvent
from app.services.product_order_late import LATE_NOTE
from app.services.product_order_moved import MOVED_NOTE
from app.services.product_order_views import _aware

# A runaway order cannot return an unbounded list; a real one has < 10 moves.
MAX_EVENTS = 50


def order_history(db: Session, order_id: Any) -> list[dict[str, Any]]:
    rows = (
        db.query(ProductOrderEvent, User.name)
        .outerjoin(User, User.id == ProductOrderEvent.actor_user_id)
        .filter(ProductOrderEvent.order_id == order_id)
        .order_by(ProductOrderEvent.created_at.asc(), ProductOrderEvent.id.asc())
        .limit(MAX_EVENTS)
        .all()
    )
    return [
        {
            "to_status": event.to_status,
            "actor": event.actor,
            # Only the business's own people are named on its own card.
            "actor_name": next(iter(str(name or "").split()), None)
            if event.actor == "business"
            else None,
            "at": _aware(event.created_at),
            # 26/12/2026: a change of the order's lines keeps its status; the
            # note says what changed (services/product_order_edit.py).
            # «moved» already names whose wish it was, so the note does not again.
            "edit_note": str(event.note or "").removeprefix(MOVED_NOTE).strip() or None
            if event.from_status == event.to_status
            else None,
            "late": event.from_status == event.to_status
            and str(event.note or "").startswith(LATE_NOTE),
            "moved": event.from_status == event.to_status
            and str(event.note or "").startswith(MOVED_NOTE),
        }
        for event, name in rows
    ]
