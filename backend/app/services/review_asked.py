# guard-ok: backend/pyproject.toml is edit-denied for CC, so the module cannot be added to [tool.mypy].files here
"""
Module:   review_asked
Purpose:  Whether a person was already asked «איך היה?» by one business. Two
          jobs ask: one after an order (product_order_outbox), one after an
          event or a workshop (registration_reminders). Each reads what the
          other sent, so a person hears it once.
Touches:  registrations, events, experiences, users, the order outbox (read).
Does NOT: remember for ever: a sign-up is deleted 30 days after its date
          (retention_purge), and its stamp with it.
Related:  services/product_order_handed_message.py::review_refusal;
          services/registration_reminders.py::_wants_no_request
History:  MEH-4467 (creation)
"""

from typing import Any

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Registration, User
from app.models.product_orders import ProductOrder, ProductOrderNotification


def asked_after_signup(db: Session, email: str, producer_id: Any) -> bool:
    """A review request went to this address after an event or a workshop."""
    found = (
        db.query(Registration.id)
        .outerjoin(Event, Registration.event_id == Event.id)
        .outerjoin(Experience, Registration.experience_id == Experience.id)
        .outerjoin(User, Experience.host_user_id == User.id)
        .filter(
            func.lower(Registration.email) == email.lower(),
            Registration.review_requested_at.isnot(None),
            or_(Event.producer_id == producer_id, User.producer_id == producer_id),
        )
        .first()
    )
    return found is not None


def asked_after_order(db: Session, user_id: Any, producer_id: Any) -> bool:
    """A review request went to this account after an order, or is owed."""
    found = (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            ProductOrderNotification.kind == "review_request",
            ProductOrderNotification.outcome.in_(("pending", "sent")),
            ProductOrder.user_id == user_id,
            ProductOrder.producer_id == producer_id,
        )
        .first()
    )
    return found is not None
