"""Two reservations of one bag by one buyer: the count takes both back (MEH-4467).

Module:   test_two_bags_one_buyer
Purpose:  She deletes her account after the pickup, with two orders the business
          never marked. The second read of the offer used to undo the first
          return, so the bag's own count was one short.
Touches:  Postgres test DB.
Related:  backend/app/services/user_deletion.py::release_reserved_bags
          · tests/test_rescue_sequences.py (the sequence test that found it)
History:  MEH-4467 (creation)
"""

from datetime import timedelta

from app.models.models import RescueOrder
from app.services.user_deletion import release_reserved_bags
from app.utils.clock import utc_now
from fastapi import BackgroundTasks

from tests.conftest import make_user
from tests.test_rescue import _seed_offer, shop  # noqa: F401


def test_both_bags_are_counted_back(db, shop):  # noqa: F811
    buyer = make_user(db, email="two-bags@example.com")
    now = utc_now()
    offer = _seed_offer(
        db,
        shop["location"],
        qty_total=4,
        qty_left=2,
        pickup_start=now - timedelta(hours=2),
        pickup_end=now - timedelta(hours=1),
        cancel_until=now - timedelta(hours=3),
    )
    for code in ("0001", "0002"):
        db.add(
            RescueOrder(
                offer_id=offer.id,
                user_id=buyer.id,
                qty=1,
                pickup_code=code,
                status="reserved",
            )
        )
    db.commit()

    assert len(release_reserved_bags(db, buyer, BackgroundTasks())) == 2
    db.commit()
    db.refresh(offer)
    assert offer.qty_left == 4
