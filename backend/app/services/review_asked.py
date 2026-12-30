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
from app.services.product_order_outbox import is_review_request
from app.utils.phone import canonical_il_msisdn, local_digits


def asked_after_signup(
    db: Session, producer_id: Any, *, email: str | None = None, phone: str | None = None
) -> bool:
    """A review request went to this address, or to who signed up with this
    phone, after an event or a workshop."""
    same_person: list[Any] = []
    if email:
        same_person.append(func.lower(Registration.email) == email.lower())
    number = canonical_il_msisdn(phone)
    if number:
        # A sign-up keeps the number as it was typed, separators off.
        typed = (number, f"+{number}", local_digits(number))
        # guard-ok: compared with every spelling a sign-up keeps, listed above
        same_person.append(Registration.phone.in_(typed))
    if not same_person:
        return False
    found = (
        db.query(Registration.id)
        .outerjoin(Event, Registration.event_id == Event.id)
        .outerjoin(Experience, Registration.experience_id == Experience.id)
        .outerjoin(User, Experience.host_user_id == User.id)
        .filter(
            or_(*same_person),
            Registration.review_requested_at.isnot(None),
            or_(Event.producer_id == producer_id, User.producer_id == producer_id),
        )
        .first()
    )
    return found is not None


def asked_after_order(
    db: Session, producer_id: Any, *, user_id: Any = None, phone: str | None = None
) -> bool:
    """A review request went to this account, or to this phone, after an
    order, or is owed."""
    same_person: list[Any] = []
    if user_id is not None:
        same_person.append(ProductOrder.user_id == user_id)
    number = canonical_il_msisdn(phone)
    if number:
        same_person.append(ProductOrder.customer_phone == number)
    if not same_person:
        return False
    found = (
        db.query(ProductOrderNotification.id)
        .join(ProductOrder, ProductOrder.id == ProductOrderNotification.order_id)
        .filter(
            is_review_request(),
            ProductOrderNotification.outcome.in_(("pending", "sent")),
            or_(*same_person),
            ProductOrder.producer_id == producer_id,
        )
        .first()
    )
    return found is not None
