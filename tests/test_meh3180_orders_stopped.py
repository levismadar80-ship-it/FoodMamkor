"""MEH-3180 — a business that did not approve the payment terms is not charged,
and customers cannot place a new paid order with it (Sapir 24/12/2026).

One test per place a customer orders, each with its open twin (`active`), so a
refusal here can only come from the state. What is free, and what was ordered
before, goes on. The last part is the ledger: an order sent on a day with no
approved track is written to that day, never to a charged one.
"""

# ruff: noqa: F811 — fixtures imported from the modules that own them
from datetime import timedelta

import pytest

from app import pricing
from app.config import settings
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingTrack
from app.models.models import GroupBuyCommit, Registration, RescueOrder
from app.services import registration_waitlist as waitlist
from app.services import billing_ledger
from app.utils.clock import israel_today, utc_now
from _test_group_buys_api__common import _make_group_buy
from _test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    code_for,
    flag_on,
    sent as codes,
    slot_of,
    stored_order,
    valid_order_payload,
)
from conftest import auth_header, make_producer, make_user
from test_meh2763_registrations import (  # noqa: F401 — fixtures
    _event,
    _experience,
    _owner,
    _signup,
    sent,
)
from test_meh4000_site_orders_filter import _business, _ids
from test_meh4320_product_order_ledger import _hand_over, _rows
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _ok
from test_rescue import _seed_offer, rescue_on, shop  # noqa: F401 — fixtures


@pytest.fixture(autouse=True)
def billing_on(monkeypatch):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "billing")


def _state(db, producer_id, state):
    db.merge(BusinessBilling(producer_id=producer_id, state=state))
    db.commit()


STOPPED_OR_NOT = pytest.mark.parametrize("state", ["page_only", "active", "unpaid"])


# ---------- where a customer orders ----------


@STOPPED_OR_NOT
def test_a_product_order(client, db, flag_on, codes, state):
    """The page was open and the code was sent before the stop."""
    bakery = Shop(db)
    slot = slot_of(client, bakery)
    order = valid_order_payload(bakery, slot, code_for(client, bakery, codes))
    _state(db, bakery.producer.id, state)
    r = client.post("/product-orders", json=order)
    assert r.status_code == (404 if state == "page_only" else 201), r.text


@STOPPED_OR_NOT
@pytest.mark.parametrize("make", [_event, _experience])
def test_a_paid_sign_up(client, db, sent, state, make):
    host = _owner(db)
    price = {"price_per_person": 80} if make is _experience else {"price": 80}
    item = make(db, host, **price)
    _state(db, host.producer_id, state)
    kind = "experiences" if make is _experience else "events"
    r = client.post(f"/{kind}/{item.id}/registrations", json=_signup())
    assert r.status_code == (409 if state == "page_only" else 201), r.text
    assert db.query(Registration).count() == (0 if state == "page_only" else 1)


@STOPPED_OR_NOT
def test_a_freed_place_is_not_offered(db, state):
    host = _owner(db)
    item = _event(db, host, price=80, max_participants=5)
    _state(db, host.producer_id, state)
    waiting = Registration(event_id=item.id)
    places = waitlist.places_to_offer(
        db, item, waiting.session_date, waiting.session_time
    )
    assert places == (0 if state == "page_only" else 5)


def test_a_free_sign_up_goes_on(client, db, sent):
    host = _owner(db)
    item = _event(db, host)
    _state(db, host.producer_id, "page_only")
    assert (
        client.post(f"/events/{item.id}/registrations", json=_signup()).status_code
        == 201
    )


@STOPPED_OR_NOT
def test_joining_a_group(client, db, state):
    producer = make_producer(db)
    group = _make_group_buy(db, producer, min_participants=5)
    early, late = make_user(db, email="a@x.co.il"), make_user(db, email="b@x.co.il")
    db.commit()

    def join(user):
        return client.post(
            f"/group-buys/{group.id}/commit",
            json={"quantity": 1},
            headers=auth_header(user),
        )

    assert join(early).status_code < 300
    _state(db, producer.id, state)
    assert join(late).status_code == (400 if state == "page_only" else 201)
    db.refresh(group)
    # Who joined before stays.
    assert len(group.commits) == (1 if state == "page_only" else 2)


@STOPPED_OR_NOT
def test_a_surprise_bag(client, db, shop, rescue_on, state):
    offer = _seed_offer(db, shop["location"])
    buyer = make_user(db, email="bag@x.co.il")
    _state(db, shop["location"].producer_id, state)
    r = client.post(
        "/rescue/orders",
        json={"offer_id": str(offer.id), "qty": 1},
        headers=auth_header(buyer),
    )
    assert r.status_code == (409 if state == "page_only" else 201), r.text


def test_the_list_the_card_and_the_page_do_not_offer_to_order(client, db, monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)
    stopped, paying = _business(db, enabled=True), _business(db, enabled=True)
    _state(db, stopped.id, "page_only")
    _state(db, paying.id, "active")
    listed = _ids(client.get("/producers", params={"site_orders": "true"}))
    assert listed == {str(paying.id)}
    cards = {
        row["id"]: row["takes_site_orders"] for row in client.get("/producers").json()
    }
    for business, takes in ((stopped, False), (paying, True)):
        assert cards[str(business.id)] is takes
        page = client.get(f"/producers/{business.id}")
        assert page.status_code == 200  # the shop itself stays
        assert page.json()["takes_site_orders"] is takes


def test_the_owner_connection_says_why(client, db, flag_on):
    bakery = Shop(db)
    _, tokens = _connect(client, bakery.owner)
    _state(db, bakery.producer.id, "page_only")
    out = _ok(_call(client, tokens["access_token"], "get_order_settings", {}))
    assert out["customers_can_order"] is False
    assert len(out["why_not"]) == 1
    assert "approves the payment terms" in out["why_not"][0]


# ---------- what is counted ----------


def _approve(db, producer_id, starts_on, ends_before=None):
    db.add(
        BillingTrack(
            producer_id=producer_id,
            track="commission",
            price_list_version=1,
            starts_on=starts_on,
            ends_before=ends_before,
            chosen_by="owner",
            chosen_at=utc_now(),
        )
    )
    _state(db, producer_id, "active")


@pytest.mark.parametrize(
    ("approved_days_ago", "counted_on_the_day_it_was_sent"),
    [(1, True), (30, False)],
)
def test_an_order_sent_before_the_approval_is_kept_out_of_the_charged_days(
    client, db, flag_on, approved_days_ago, counted_on_the_day_it_was_sent
):
    bakery = Shop(db)
    order = stored_order(db, bakery, "ready", pickup_code="4821")
    order.created_at = utc_now() - timedelta(days=5)
    _approve(db, bakery.producer.id, israel_today() - timedelta(days=approved_days_ago))
    assert _hand_over(client, bakery, order).status_code == 200
    (row,) = _rows(db)
    age = utc_now() - row.occurred_at.replace(tzinfo=utc_now().tzinfo)
    assert (age > timedelta(days=4)) is counted_on_the_day_it_was_sent


@pytest.mark.parametrize("approved", [True, False])
def test_the_same_holds_when_the_track_starts_before_the_phase_moves(
    client, db, flag_on, monkeypatch, approved
):
    """While billing is off, a business with no track keeps today's date."""
    monkeypatch.setattr(pricing, "BILLING_PHASE", "launch")
    bakery = Shop(db)
    order = stored_order(db, bakery, "ready", pickup_code="4821")
    order.created_at = utc_now() - timedelta(days=5)
    if approved:
        _approve(db, bakery.producer.id, israel_today() - timedelta(days=1))
    assert _hand_over(client, bakery, order).status_code == 200
    (row,) = _rows(db)
    age = utc_now() - row.occurred_at.replace(tzinfo=utc_now().tzinfo)
    assert (age > timedelta(days=4)) is approved


def test_a_group_order_and_a_bag_sent_before_the_approval_are_kept_out_too(db, shop):
    producer = make_producer(db)
    group = _make_group_buy(db, producer, status="funded")
    sent_at = utc_now() - timedelta(days=5)
    joined = GroupBuyCommit(
        group_buy_id=group.id,
        user_id=make_user(db, email="g@x.co.il").id,
        quantity=1,
        created_at=sent_at,
    )
    offer = _seed_offer(db, shop["location"])
    bag = RescueOrder(
        offer_id=offer.id,
        user_id=make_user(db, email="r@x.co.il").id,
        qty=1,
        pickup_code="0431",
        created_at=sent_at,
    )
    db.add_all([joined, bag])
    db.flush()
    for business in (producer.id, shop["location"].producer_id):
        _approve(db, business, israel_today())
    billing_ledger.record_group_buy_fulfilled(db, group, [joined])
    billing_ledger.count_bag_and_commit(db, bag)
    rows = db.query(BillableEvent).all()
    assert {r.kind for r in rows} == {"group_buy_order", "rescue_bag"}
    for row in rows:
        age = utc_now() - row.occurred_at.replace(tzinfo=utc_now().tzinfo)
        assert age > timedelta(days=4), row.kind


def test_while_billing_is_off_an_order_counts_on_the_day_it_is_handed(
    client, db, flag_on, monkeypatch
):
    monkeypatch.setattr(pricing, "BILLING_PHASE", "launch")
    bakery = Shop(db)
    order = stored_order(db, bakery, "ready", pickup_code="4821")
    order.created_at = utc_now() - timedelta(days=5)
    db.commit()
    assert _hand_over(client, bakery, order).status_code == 200
    (row,) = db.query(BillableEvent).all()
    age = utc_now() - row.occurred_at.replace(tzinfo=utc_now().tzinfo)
    assert age < timedelta(hours=1)
