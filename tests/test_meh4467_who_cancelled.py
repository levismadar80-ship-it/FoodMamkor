"""MEH-4467: the order page names the business as the one who cancelled only
when it was, and knows when the buyer answered that she can't come."""

import pytest

from app.services.product_order_state import Actor, apply_transition
from app.services.product_order_views import buyer_view
from app.utils.clock import utc_now
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order
from tests.test_meh4066_buyer_order_emails import _buyer


@pytest.mark.parametrize(
    ("actor", "start", "by_business"),
    [("business", "confirmed", True), ("customer", "pending", False)],
)
def test_the_buyer_view_says_who_cancelled(db, actor, start, by_business):
    order = due_order(
        db, Shop(db), start, user_id=_buyer(db, f"{actor}@example.com").id
    )
    assert buyer_view(db, order)["cancelled_by_business"] is False
    apply_transition(db, order, "cancelled", Actor(actor))
    db.commit()
    assert buyer_view(db, order)["cancelled_by_business"] is by_business


def test_the_buyer_view_knows_she_cannot_come(db):
    order = due_order(
        db, Shop(db), "confirmed", user_id=_buyer(db, "cant@example.com").id
    )
    assert buyer_view(db, order)["cant_come"] is False
    order.arrival_cant_at = utc_now()
    db.commit()
    assert buyer_view(db, order)["cant_come"] is True
