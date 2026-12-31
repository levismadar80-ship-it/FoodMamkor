"""MEH-3180: the pages of a business that takes no new paid order say so.

The server already refused the order; the pages of its event, workshop, group
buy and bag still showed the form until it was pressed. Each case has its open
twin, so a closed page can only come from the state.
"""

# ruff: noqa: F811 — fixtures imported from the modules that own them
import pytest

from app import pricing
from app.models.billing import BusinessBilling
from app.services import mcp_activities
from _test_group_buys_api__common import _make_group_buy
from conftest import auth_header, make_producer, make_user
from test_meh2763_registrations import _event, _experience, _owner
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401 — fixtures


@pytest.fixture(autouse=True)
def billing_on(monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")


def _state(db, producer_id, state):
    db.merge(BusinessBilling(producer_id=producer_id, state=state))
    db.commit()


STATES = pytest.mark.parametrize(
    ("state", "closed"), [("page_only", True), ("active", False)]
)


@STATES
@pytest.mark.parametrize("make", [_event, _experience])
def test_a_paid_event_or_workshop_page(client, db, state, closed, make):
    host = _owner(db)
    price = {"price_per_person": 80} if make is _experience else {"price": 80}
    item = make(db, host, **price)
    _state(db, host.producer_id, state)
    kind = "experiences" if make is _experience else "events"
    page = client.get(f"/{kind}/{item.id}")
    assert (page.status_code, page.json()["signup_closed"]) == (200, closed)


@pytest.mark.parametrize("make", [_event, _experience])
def test_a_free_event_or_workshop_stays_open(client, db, make):
    host = _owner(db)
    item = make(db, host)
    _state(db, host.producer_id, "page_only")
    kind = "experiences" if make is _experience else "events"
    assert client.get(f"/{kind}/{item.id}").json()["signup_closed"] is False


@STATES
def test_a_group_buy_page_and_the_list(client, db, state, closed):
    producer = make_producer(db)
    group = _make_group_buy(db, producer)
    owner = make_user(db, email="shop@example.com", role="producer")
    owner.producer_id = producer.id
    _state(db, producer.id, state)
    page = client.get(f"/group-buys/{group.id}")
    assert (page.status_code, page.json()["joins_closed"]) == (200, closed)
    # The business sees its own switch, which it did not touch.
    own = client.get(f"/group-buys/{group.id}", headers=auth_header(owner))
    assert own.json()["joins_closed"] is False


@STATES
def test_a_surprise_bag_page_and_the_list(client, db, shop, rescue_on, state, closed):
    offer = _seed_offer(db, shop["location"])
    _state(db, shop["location"].producer_id, state)
    page = client.get(f"/rescue/offers/{offer.id}")
    assert page.status_code == 200
    assert page.json()["state"] == ("ended" if closed else "available")
    listed = client.get("/rescue/offers").json()
    assert len(listed) == (0 if closed else 1)


@STATES
def test_the_group_is_in_no_list_that_says_joining_is_open(client, db, state, closed):
    producer = make_producer(db)
    group = _make_group_buy(db, producer)
    group.bulk_min_units, group.bulk_price_per_unit = 10, 5
    db.commit()
    _state(db, producer.id, state)
    counts = client.get("/group-buys/counts").json()
    assert counts["open"] == (0 if closed else 1)
    assert len(client.get("/group-buys?status=open").json()) == (0 if closed else 1)
    (card,) = client.get("/producers").json()
    assert (card["bulk_offer"] is None) is closed


@STATES
def test_the_event_lists_and_the_ai_assistant(client, db, state, closed):
    host = _owner(db)
    _event(db, host, price=80)
    _experience(db, host, price_per_person=80)
    _state(db, host.producer_id, state)
    (row,) = client.get("/events").json()
    assert row["signup_closed"] is closed
    expected = "closed" if closed else "site_form"
    for search in (mcp_activities.search_events, mcp_activities.search_experiences):
        (found,) = search(db, {})["results"]
        assert found["sign_up"]["method"] == expected
