"""MEH-3691 follow-up (Sapir 04/12) — the business's own account does not
reserve its own surprise bag. Product orders and group buys were refused on
22/11; a bag was not, so an owner could take stock her buyers were waiting for.

Shown red before the fix: without the ownership check in rescue_writes.reserve
the first test gets 201 and qty_left drops to 1."""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
from conftest import auth_header, make_producer, make_user

from app.models.models import RescueOrder
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401
from app.api_errors import detail_text

OWN_BUSINESS_DETAIL = "אי אפשר להזמין מבית עסק בבעלות החשבון הזה"


def _reserve(client, offer, user):
    return client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(user),
    )


def test_an_owner_cannot_reserve_her_own_bag(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"], qty_total=2)
    res = _reserve(client, offer, shop["owner"])
    assert res.status_code == 403, res.text
    assert detail_text(res.json()["detail"]) == OWN_BUSINESS_DETAIL
    db.refresh(offer)
    assert offer.qty_left == 2
    assert db.query(RescueOrder).count() == 0


def test_an_owner_of_another_business_reserves_like_a_customer(
    client, db, shop, rescue_on
):
    offer = _seed_offer(db, shop["location"], qty_total=2)
    other_business = make_producer(db, name="מאפייה אחרת", city="חיפה")
    other = make_user(db, email="otherowner@example.com", role="producer")
    other.producer_id = other_business.id
    other.is_producer = True
    db.commit()
    res = _reserve(client, offer, other)
    assert res.status_code == 201, res.text
    assert db.query(RescueOrder).one().user_id == other.id
