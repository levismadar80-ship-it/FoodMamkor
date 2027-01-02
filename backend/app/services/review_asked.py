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

from typing import Any, cast

from sqlalchemy import ColumnElement, func, or_
from sqlalchemy.orm import Session

from app.models.models import Event, Experience, Registration, User
from app.models.product_orders import ProductOrder, ProductOrderNotification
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
    # Lazy: the outbox imports this module.
    from app.services.product_order_outbox import review_requests

    same_person: list[Any] = []
    if user_id is not None:
        same_person.append(ProductOrder.user_id == user_id)
    number = canonical_il_msisdn(phone)
    if number:
        same_person.append(ProductOrder.customer_phone == number)
    if not same_person:
        return False
    found = (
        review_requests(db)
        .filter(
            ProductOrderNotification.outcome.in_(("pending", "sent")),
            or_(*same_person),
            ProductOrder.producer_id == producer_id,
        )
        .first()
    )
    return found is not None


def same_buyer(order: ProductOrder) -> ColumnElement[bool]:
    """Orders of the same person: her account, or the phone she ordered with
    (a guest who ordered twice, or who opened an account in between)."""
    by_phone = ProductOrder.customer_phone == order.customer_phone
    if order.user_id is None:
        return by_phone
    if not order.customer_phone:
        return cast("ColumnElement[bool]", ProductOrder.user_id == order.user_id)
    return or_(ProductOrder.user_id == order.user_id, by_phone)


def asked_after_another_order(db: Session, order: ProductOrder) -> bool:
    """MEH-3624: one «איך היה?» per buyer per business, ever: a second order
    from the same place is not a reason to ask again."""
    # Lazy: the outbox imports this module.
    from app.services.product_order_outbox import review_requests

    earlier = review_requests(db).filter(
        ProductOrderNotification.outcome == "sent",
        same_buyer(order),
        ProductOrder.producer_id == order.producer_id,
        ProductOrder.id != order.id,
    )
    return earlier.first() is not None
