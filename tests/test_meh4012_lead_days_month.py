"""MEH-4012 (part A) — a product can ask to be ordered up to 30 days ahead,
and the slot horizon grows with it.

The cells: the horizon is 14 with no lead or a short one · a week past a long
lead · never past 60 · the owner may set 30 and not 31 · with a 30-day product
on the menu, the menu offers a day 30 days off and an order for it goes
through · with no long lead the menu still stops at 14 days · a long lead on a
product that is off the menu does not widen it · a weekly repeat is refused
for a product asked more than 7 days ahead (next week's order is made 7 days
before its slot) and still taken at 7.
"""

from datetime import UTC, datetime

import pytest

from app.models.product_orders import PRODUCT_LEAD_DAYS_MAX
from app.routers import product_order_offer as offer_router
from app.services import product_lead_days as ld
from app.services import product_order_create as create_service
from app.services import product_order_repeat as rep
from app.services.product_order_slots import (
    SLOT_HORIZON_DAYS,
    SLOT_HORIZON_MAX_DAYS,
    horizon_days,
)
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user

_FROZEN = datetime.now(UTC).replace(tzinfo=None)


@pytest.fixture(autouse=True)
def _one_clock(monkeypatch):
    monkeypatch.setattr(offer_router, "utc_now", lambda: _FROZEN)
    monkeypatch.setattr(create_service, "utc_now", lambda: _FROZEN)


def _days_offered(client, shop) -> list[int]:
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    return sorted(
        {
            ld.days_ahead(datetime.fromisoformat(s["start"]), _FROZEN)
            for s in menu["slots"]
            if s["fulfilment"] == "pickup"
        }
    )


def _put(client, shop, product, **over):
    body = {"is_orderable": True, "in_stock": True, "contains_alcohol": False, **over}
    return client.put(
        f"/producers/me/products/{product.id}/ordering", json=body, headers=shop.headers
    )


@pytest.mark.parametrize(
    ("lead", "expected"),
    [(None, 14), (1, 14), (7, 14), (8, 15), (30, 37), (53, 60), (90, 60)],
)
def test_horizon_days(lead, expected):
    assert horizon_days(lead) == expected


def test_the_horizon_bounds():
    assert horizon_days(None) == SLOT_HORIZON_DAYS
    assert horizon_days(10_000) == SLOT_HORIZON_MAX_DAYS


def test_owner_may_ask_for_thirty_days_and_not_more(client, db, flag_on):
    shop = Shop(db)
    assert PRODUCT_LEAD_DAYS_MAX == 30
    assert _put(client, shop, shop.bread, lead_days=30).status_code == 200
    assert _put(client, shop, shop.bread, lead_days=31).status_code == 422
    db.refresh(shop.bread)
    assert shop.bread.lead_days == 30


def test_without_a_long_lead_the_menu_stops_at_fourteen_days(client, db, flag_on):
    shop = Shop(db)
    assert max(_days_offered(client, shop)) == SLOT_HORIZON_DAYS - 1


def test_a_thirty_day_product_widens_the_menu_and_can_be_ordered(
    client, db, flag_on, sent
):
    shop = Shop(db)
    shop.bread.lead_days = 30
    db.commit()
    days = _days_offered(client, shop)
    assert max(days) == horizon_days(30) - 1
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    far = next(
        s["start"]
        for s in menu["slots"]
        if s["fulfilment"] == "pickup"
        and ld.days_ahead(datetime.fromisoformat(s["start"]), _FROZEN) == 30
    )
    code = code_for(client, shop, sent)
    body = valid_order_payload(
        shop, far, code, items=[{"product_id": str(shop.bread.id), "qty": 1}]
    )
    res = client.post("/product-orders", json=body)
    assert res.status_code == 201, res.text


def test_a_long_lead_off_the_menu_does_not_widen_it(client, db, flag_on):
    shop = Shop(db)
    shop.bread.lead_days = 30
    shop.bread.is_orderable = False
    db.commit()
    assert max(_days_offered(client, shop)) == SLOT_HORIZON_DAYS - 1


def _repeat_order(client, db, shop, sent, lead):
    """A logged-in order with «כל שבוע» for bread asked `lead` days ahead, on
    a slot that the lead allows."""
    shop.bread.lead_days = lead
    db.commit()
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    start = next(
        s["start"]
        for s in menu["slots"]
        if s["fulfilment"] == "pickup"
        and ld.days_ahead(datetime.fromisoformat(s["start"]), _FROZEN) >= lead + 1
    )
    body = valid_order_payload(
        shop, start, code_for(client, shop, sent), repeat_weekly=True
    )
    buyer = make_user(db, email="repeat4012@example.com")
    return client.post("/product-orders", json=body, headers=auth_header(buyer))


def test_a_product_asked_over_a_week_ahead_cannot_repeat_weekly(
    client, db, flag_on, sent
):
    res = _repeat_order(client, db, Shop(db), sent, lead=8)
    assert res.status_code == 409, res.text
    assert res.json()["detail"] == rep.LONG_LEAD_DETAIL


def test_a_product_asked_a_week_ahead_still_repeats(client, db, flag_on, sent):
    res = _repeat_order(client, db, Shop(db), sent, lead=7)
    assert res.status_code == 201, res.text
    assert res.json()["repeat"] == "active"
