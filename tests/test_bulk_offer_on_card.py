"""Quantity price on the listing card (Topaz 16/12).

MEH-4698. A business's quantity price (MEH-4439, `bulk_min_units` / `bulk_price_per_unit`
on a group buy) showed only on the group's own page. GET /producers now carries
it as `bulk_offer`, so a restaurant sees «מ-10 שק, 80 ליחידה» in the listing,
as Shopify B2B shows the volume price beside the product.

The card promises only what the group's page promises (GroupBuyBulkOffer.jsx):
the group is public and takes joins (open, or funded, MEH-3289), joining is
not closed, it is not full, units are left for the minimum, the cap allows it,
and the price is below what a unit costs now (tiers).
"""

# ruff: noqa: F811
from datetime import timedelta
from decimal import Decimal

import pytest

from app.models.models import GroupBuyCommit
from app.utils.clock import utc_now
from conftest import make_user
from test_meh3824_offer_filters import _business, _group_buy, _row

BULK = dict(bulk_min_units=10, bulk_price_per_unit=Decimal("80"))


def test_no_quantity_price_no_offer(client, db):
    b = _business(db, "קמח בלי הנחה")
    _group_buy(db, b)
    assert _row(client, b)["bulk_offer"] is None


def test_open_group_with_quantity_price_shows_it(client, db):
    b = _business(db, "קמח עם הנחה")
    gb = _group_buy(db, b, **BULK)
    offer = _row(client, b)["bulk_offer"]
    assert offer == {
        "group_buy_id": str(gb.id),
        "product_name": "קמח מלא",
        "unit": "שק",
        "min_units": 10,
        "price_per_unit": "80.00",
    }


@pytest.mark.parametrize(
    "over",
    [
        pytest.param({"joins_closed_at": utc_now()}, id="joining-closed"),
        pytest.param(
            {"deadline": utc_now() - timedelta(hours=1)}, id="deadline-passed"
        ),
        pytest.param({"status": "cancelled"}, id="cancelled"),
        pytest.param({"max_units": 5}, id="cap-below-minimum"),
        pytest.param(
            {"final_price_per_unit": Decimal("75")}, id="price-now-already-lower"
        ),
    ],
)
def test_offer_hidden_when_the_group_page_would_hide_it(client, db, over):
    b = _business(db, f"קמח {sorted(over)[0]}")
    gb = _group_buy(db, b, **BULK, **over)
    _join(db, gb, 3)  # one join of 3 units: max_units 12 leaves 9 < 10
    assert _row(client, b)["bulk_offer"] is None


def _join(db, gb, quantity):
    user = make_user(db, email=f"buyer-{gb.id}@example.com")
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=user.id, quantity=quantity))
    db.commit()


def test_funded_group_still_shows_it(client, db):
    b = _business(db, "קבוצה שהגיעה ליעד")
    gb = _group_buy(db, b, status="funded", **BULK)
    assert _row(client, b)["bulk_offer"]["group_buy_id"] == str(gb.id)


def test_nearest_group_ineligible_the_next_one_wins(client, db):
    b = _business(db, "הקרובה סגורה")
    _group_buy(
        db, b, deadline=utc_now() + timedelta(days=1), joins_closed_at=utc_now(), **BULK
    )
    later = _group_buy(db, b, deadline=utc_now() + timedelta(days=5), **BULK)
    assert _row(client, b)["bulk_offer"]["group_buy_id"] == str(later.id)


def test_two_groups_the_nearer_deadline_wins(client, db):
    b = _business(db, "שתי קבוצות")
    _group_buy(db, b, deadline=utc_now() + timedelta(days=9), **BULK)
    near = _group_buy(
        db,
        b,
        deadline=utc_now() + timedelta(days=2),
        bulk_min_units=5,
        bulk_price_per_unit=Decimal("85"),
    )
    offer = _row(client, b)["bulk_offer"]
    assert offer["group_buy_id"] == str(near.id)
    assert offer["min_units"] == 5
