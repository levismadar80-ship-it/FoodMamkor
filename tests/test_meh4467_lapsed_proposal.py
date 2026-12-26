"""MEH-4467: the order page must not say the business did not answer when it
was the buyer who did not answer the change the business proposed."""

import pytest

from app.services.product_order_state import SYSTEM, apply_transition
from app.services.product_order_views import buyer_view
from tests.test_meh3263_order_route import Shop
from tests.test_meh3296_order_notifications import due_order
from tests.test_meh4066_buyer_order_emails import _buyer


@pytest.mark.parametrize(
    ("start", "lapsed"), [("change_proposed", True), ("pending", False)]
)
def test_the_buyer_view_says_whose_silence_ended_the_request(db, start, lapsed):
    order = due_order(
        db, Shop(db), start, user_id=_buyer(db, f"{start}@example.com").id
    )
    apply_transition(db, order, "expired", SYSTEM)
    db.commit()
    assert buyer_view(db, order)["lapsed_proposal"] is lapsed
