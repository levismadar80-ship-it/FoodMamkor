"""
Module:   review_ordered_here
Purpose:  Which reviewers of one business received an order from it through
          the site, so their review shows «הזמנה דרך מהמקור» (Amazon
          «Verified purchase», Etsy «Purchased item»). Computed at read time
          from product_orders; nothing is stored on the review.
Touches:  product_orders (read only, one query per list).
Does NOT: decide who may review (routers/reviews.py, guards 1-3), or change a
          rating or the order of reviews.
Related:  app/routers/reviews.py `_serialize`;
          app/services/product_order_views.py `review_url` (the link a
          buyer gets once the order is handed).
History:  MEH-4127 (creation)
"""

from collections.abc import Iterable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.product_orders import ProductOrder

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
    return {row[0] for row in rows}
