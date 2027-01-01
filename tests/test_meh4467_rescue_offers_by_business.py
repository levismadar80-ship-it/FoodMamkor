"""MEH-4467 — GET /rescue/offers?producer_id= lists one business's bags.

The bag page's «more from this business» reads it. Shown red against a broken
build (PR body): the filter dropped from `public_offers` ->
test_only_the_asked_business.
"""

# ruff: noqa: F811 — fixtures reused from test_rescue.py are injected by name.
import uuid

from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401


def test_only_the_asked_business(client, db, shop, rescue_on):
    offer = _seed_offer(db, shop["location"])
    db.commit()
    mine = str(shop["location"].producer_id)

    rows = client.get("/rescue/offers", params={"producer_id": mine}).json()
    assert [r["id"] for r in rows] == [str(offer.id)]

    other = client.get("/rescue/offers", params={"producer_id": str(uuid.uuid4())})
    assert other.status_code == 200
    assert other.json() == []


def test_a_malformed_business_id_is_refused(client, db, shop, rescue_on):
    bad = client.get("/rescue/offers", params={"producer_id": "not-an-id"})
    assert bad.status_code == 422
