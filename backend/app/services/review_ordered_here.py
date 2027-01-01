"""
Module:   review_ordered_here
Purpose:  Which reviewers of one business received an order from it through
          the site, so their review shows «הזמנה דרך מהמקור» (Amazon
          «Verified purchase», Etsy «Purchased item»). Computed at read time
          from product_orders and rescue_orders; nothing is stored on the
          review. MEH-4242: the same fact also opens the review form
          (`received_an_order`, routers/reviews.py guard 3), and so does a
          sign-up to an event or workshop that took place
          (`signed_up_and_took_place`), which never gets the label: it is not
          an order.
Touches:  product_orders, rescue_orders, rescue_offers, producer_locations
          (read only, two queries per list); registrations, events,
          experiences, users (read only, one query, the gate alone).
Does NOT: change a rating or the order of reviews. Does not ask who came to
          an event: the owner's «לא הגיע» would let a business block the
          review of an unhappy guest, and a click alone already opens the form.
          Sign-ups are deleted 30 days after the date
          (retention_purge.py) and cancelled when the owner reuses the item
          for a new date, so that proof ends there.
Related:  app/routers/reviews.py `_serialize`;
          app/services/product_order_views.py `review_url` (the link a
          buyer gets once the order is handed).
History:  MEH-4127 (creation); MEH-4242 (rescue bags count, gate reads it);
          Refs MEH-4467 (sign-ups open the gate, 29/12/2026, Sapir's go)
"""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.catalog import ProducerLocation
from app.models.models import Event, Experience, Registration, User
from app.models.product_orders import ProductOrder
from app.models.rescue import RescueOffer, RescueOrder
from app.utils.clock import israel_today

# MEH-4127: only an order the buyer received. Pending, confirmed, declined,
# cancelled and no-show orders say nothing about the food.
_RECEIVED = "handed"


def ordered_here_user_ids(
    db: Session, producer_id: UUID, user_ids: Iterable[UUID]
) -> set[UUID]:
    """The ids among `user_ids` with a handed order from `producer_id`."""
    wanted = {uid for uid in user_ids if uid is not None}
    if not wanted:
        return set()
    rows = (
        db.query(ProductOrder.user_id)
        .filter(
            ProductOrder.producer_id == producer_id,
            ProductOrder.status == _RECEIVED,
            ProductOrder.user_id.in_(wanted),
        )
        .distinct()
        .all()
    )
    # MEH-4242: a collected rescue bag is an order received from the business
    # too. A bag hangs off a location, so the business is the location's.
    bags = (
        db.query(RescueOrder.user_id)
        .join(RescueOffer, RescueOffer.id == RescueOrder.offer_id)
        .join(ProducerLocation, ProducerLocation.id == RescueOffer.producer_location_id)
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOrder.status == _RECEIVED,
            RescueOrder.user_id.in_(wanted),
        )
        .distinct()
        .all()
    )
    return {row[0] for row in rows} | {row[0] for row in bags}


def received_an_order(db: Session, producer_id: UUID, user_id: UUID) -> bool:
    """MEH-4242: whether `user_id` received an order (a product order or a
    rescue bag) from `producer_id`. The review gate reads it: an order the
    business handed over is proof of contact, the strongest there is."""
    return user_id in ordered_here_user_ids(db, producer_id, [user_id])


def signed_up_and_took_place(db: Session, producer_id: UUID, user: User) -> bool:
    """A sign-up carries an email and no account, so it is matched only to an
    account that proved the address is hers: anyone can type one."""
    if not user.email_verified or not user.email:
        return False
    today = israel_today()
    # A recurring workshop's own date is a placeholder, so only a sign-up for
    # one of its dates says when it took place.
    workshop_day = func.coalesce(Registration.session_date, Experience.event_date)
    dated = or_(
        Registration.session_date.isnot(None), Experience.is_recurring.isnot(True)
    )
    found = (
        db.query(Registration.id)
        .outerjoin(Event, Event.id == Registration.event_id)
        .outerjoin(Experience, Experience.id == Registration.experience_id)
        .outerjoin(User, User.id == Experience.host_user_id)
        .filter(
            func.lower(Registration.email) == str(user.email).lower(),
            Registration.status == "registered",
            or_(
                and_(Event.producer_id == producer_id, Event.event_date < today),
                and_(
                    User.producer_id == producer_id,
                    Experience.status == "approved",
                    dated,
                    workshop_day < today,
                ),
            ),
        )
        .first()
    )
    return found is not None
