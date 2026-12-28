"""
Module:   review_ordered_here
Purpose:  Which reviewers of one business received an order from it through
          the site, so their review shows «הזמנה דרך מהמקור» (Amazon
          «Verified purchase», Etsy «Purchased item»). Computed at read time
          from product_orders and rescue_orders; nothing is stored on the
          review. MEH-4242: the same fact also opens the review form
          (`received_an_order`, routers/reviews.py guard 3).
Touches:  product_orders, rescue_orders, rescue_offers, producer_locations
          (read only, two queries per list).
Does NOT: change a rating or the order of reviews.
Related:  app/routers/reviews.py `_serialize`;
          app/services/product_order_views.py `review_url` (the link a
          buyer gets once the order is handed).
History:  MEH-4127 (creation); MEH-4242 (rescue bags count, gate reads it)
"""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.catalog import ProducerLocation
from app.models.product_orders import ProductOrder
from app.models.rescue import RescueOffer, RescueOrder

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
