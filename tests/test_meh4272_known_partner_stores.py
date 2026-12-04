"""MEH-4272: GET /partner-stores — the store names the «שמות החנויות» field
offers as one-tap suggestions.

The seed list always comes first; then every name a live business already
lists, most-used first, one entry per name whatever its letter case. A
pending or rejected business does not leak its stores into the list.
"""

from app.routers.partner_stores import SEED_PARTNER_STORES
from tests.conftest import make_producer


def _with_stores(db, stores, *, status="approved", name="משק 4272"):
    producer = make_producer(db, name=name, status=status)
    producer.partner_stores = stores
    db.commit()
    return producer


def test_seed_list_alone_when_no_business_lists_a_store(client):
    resp = client.get("/partner-stores")
    assert resp.status_code == 200, resp.text
    assert resp.json() == list(SEED_PARTNER_STORES)


def test_names_from_live_businesses_follow_the_seed_most_used_first(client, db):
    _with_stores(db, ["שוק הכרמל אונליין", "Green Box"], name="משק א")
    _with_stores(db, ["green box", "פארמרים"], name="משק ב")
    resp = client.get("/partner-stores")
    names = resp.json()
    assert names[: len(SEED_PARTNER_STORES)] == list(SEED_PARTNER_STORES)
    extra = names[len(SEED_PARTNER_STORES) :]
    # «Green Box» is on two businesses, so it comes before the one-business
    # name; the two spellings are one entry; «פארמרים» is already in the seed.
    assert extra == ["Green Box", "שוק הכרמל אונליין"]


def test_a_pending_business_does_not_leak_its_stores(client, db):
    _with_stores(db, ["חנות סודית"], status="pending", name="משק ממתין")
    assert "חנות סודית" not in client.get("/partner-stores").json()
