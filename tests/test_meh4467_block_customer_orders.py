"""MEH-4467 (Sapir 26/12/2026): an admin blocks a customer who has open orders.

The cells: the dialog's count per kind (product order, bag, group buy, sign-up)
and what it leaves out (over, closed, another person's) · blocked without the
tick: all of it stays · with the tick: all of it is cancelled, the bag and the
group place come back, one email to the customer, each business told once and
never why · a sign-up under an address she did not prove is not hers · weekly
repeats stop with every block, also for an account blocked before this ·
lifting a block cancels nothing.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta

import pytest
from fastapi import BackgroundTasks

from app.models import Registration
from app.models.email_outbox import EmailOutbox
from app.models.models import (
    GroupBuy,
    GroupBuyCommit,
    GroupBuyWaitlist,
    RescueOffer,
    RescueOrder,
)
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import ProductOrder, ProductOrderNotification
from app.models.billing import BillableEvent
from app.services import billing_ledger
from app.services import group_buy_capacity as capacity
from app.services import product_order_repeat as rep
from app.services import registration_emails
from app.utils.clock import utc_now
from _test_meh3263_order_route__common import (  # noqa: F401
    Shop,
    code_for,
    flag_on,
    sent,
    valid_order_payload,
)
from tests.conftest import auth_header, make_user
from tests.test_meh3227_delist_cascade import _admin, _bag, _business, _event, _signup
from tests.test_meh3375_block_impact import _group_buy

EMAIL = "blocked@example.com"


@pytest.fixture
def customer(db):
    return make_user(db, email=EMAIL, email_verified=True)


def _hold_bag(db, customer, producer, **over):
    offer = _bag(db, producer, [], **over)
    offer.qty_left -= 1
    db.add(
        RescueOrder(offer_id=offer.id, user_id=customer.id, qty=1, pickup_code="7788")
    )
    db.commit()
    return offer


def _join(db, customer, producer, status="open", others=()):
    gb = _group_buy(db, producer, list(others), status=status)
    db.add(GroupBuyCommit(group_buy_id=gb.id, user_id=customer.id, quantity=1))
    db.commit()
    return gb


def _order(client, shop, sent, customer, **over):
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    slot = [s["start"] for s in menu["slots"] if s["fulfilment"] == "pickup"][2]
    body = valid_order_payload(shop, slot, code_for(client, shop, sent), **over)
    r = client.post("/product-orders", json=body, headers=auth_header(customer))
    assert r.status_code in (200, 201), r.text


def _impact(client, admin, user):
    r = client.get(f"/admin/users/{user.id}/block-impact", headers=auth_header(admin))
    assert r.status_code == 200, r.text
    return r.json()


def _block(client, admin, user, cancel=None):
    params = {} if cancel is None else {"cancel_orders": cancel}
    r = client.post(
        f"/admin/users/{user.id}/block", params=params, headers=auth_header(admin)
    )
    assert r.status_code == 200, r.text
    return r.json()


def _mails(db, kind):
    return db.query(EmailOutbox).filter(EmailOutbox.kind == kind).all()


@pytest.fixture
def everything(client, db, flag_on, sent, customer):
    """One of each kind, at two businesses."""
    shop = Shop(db)
    _order(client, shop, sent, customer)
    producer, _owner = _business(db)
    bag = _hold_bag(db, customer, producer)
    gb = _join(db, customer, producer)
    reg = _signup(db, _event(db, producer), EMAIL)
    return shop, producer, bag, gb, reg


def test_a_customer_with_nothing_open(client, db, customer):
    assert _impact(client, _admin(db), customer) == {
        "business_name": None,
        "open_bookings": 0,
        "own_orders": 0,
        "own_repeats": 0,
    }


def test_the_count_is_what_is_ahead_and_hers(client, db, customer, everything):
    _shop, producer, *_ = everything
    now = utc_now()
    _hold_bag(
        db,
        customer,
        producer,
        pickup_start=now - timedelta(hours=3),
        pickup_end=now - timedelta(hours=1),
    )
    _join(db, customer, producer, status="cancelled")
    past = _signup(db, _event(db, producer, days=-3), "past@example.com")
    past.email = EMAIL
    db.commit()
    _signup(db, _event(db, producer), "else@example.com")
    assert _impact(client, _admin(db), customer)["own_orders"] == 4


def test_without_the_tick_everything_stays(client, db, customer, everything):
    _shop, _producer, bag, gb, reg = everything
    assert _block(client, _admin(db), customer)["orders_cancelled"] == 0
    db.expire_all()
    assert customer.is_blocked
    assert db.query(ProductOrder).one().status != "cancelled"
    assert db.query(RescueOrder).one().status == "reserved"
    assert db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id).count() == 1
    assert db.get(Registration, reg.id).status == "registered"
    assert _mails(db, "blocked_orders_customer") == []


def test_with_the_tick_everything_is_cancelled(client, db, customer, everything):
    shop, producer, bag, gb, reg = everything
    admin = _admin(db)
    shown = _impact(client, admin, customer)["own_orders"]
    assert _block(client, admin, customer, cancel=True)["orders_cancelled"] == shown
    db.expire_all()
    assert db.query(ProductOrder).one().status == "cancelled"
    assert db.query(RescueOrder).one().status == "cancelled"
    offer = db.get(RescueOffer, bag.id)
    assert offer.qty_left == offer.qty_total
    assert db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id).count() == 0
    assert db.get(GroupBuy, gb.id).status == "open"
    assert db.get(Registration, reg.id).status == "cancelled"

    [mail] = _mails(db, "blocked_orders_customer")
    assert mail.to_email == EMAIL
    assert mail.subject == "ההזמנות הפתוחות שלכם במהמקור בוטלו"
    assert mail.body.count("•") == 4
    assert shop.producer.name in mail.body and producer.name in mail.body
    # The business of the bag and the group: one email with both, and no word
    # about a blocked account.
    [told] = _mails(db, "blocked_orders_business")
    assert told.body.count("•") == 2 and "7788" in told.body
    assert told.subject == f"{producer.name}: הזמנות של {customer.name} בוטלו"
    assert "נחסם" not in told.subject + told.body
    # The product order's own business: «בוטלה» by email, and the buyer hears
    # of it once, in the email above.
    owed = {
        n.kind
        for n in db.query(ProductOrderNotification)
        if n.kind in ("buyer_cancelled", "closed")
    }
    assert owed == {"buyer_cancelled"}


def test_one_order_reads_as_one(client, db, customer):
    customer.name = "נועה https://www.example.com"
    producer, _owner = _business(db)
    _hold_bag(db, customer, producer)
    _block(client, _admin(db), customer, cancel=True)
    db.expire_all()
    [mail] = _mails(db, "blocked_orders_customer")
    assert mail.subject == "ההזמנה הפתוחה שלכם במהמקור בוטלה"
    assert "ביטלנו את ההזמנה הפתוחה שלכם" in mail.body
    [told] = _mails(db, "blocked_orders_business")
    assert "ביטל הזמנה של נועה" in told.body
    # The name is the buyer's own text: no address in it becomes a link.
    assert "www.example.com" not in told.subject + told.body


def test_the_business_reads_who_cancelled(client, db, customer, everything):
    from app.services.product_order_outbox import _business_text

    _block(client, _admin(db), customer, cancel=True)
    db.expire_all()
    order = db.query(ProductOrder).one()
    _t, _subject, body = _business_text("buyer_cancelled", order, utc_now())
    assert "בוטלה על ידי צוות מהמקור" in body
    assert "לבקשת הלקוח" not in body and "נחסם" not in body


def test_a_funded_group_opens_again_and_the_rest_stay(client, db, customer):
    producer, _owner = _business(db)
    others = [f"o{i}@example.com" for i in range(4)]
    gb = _join(db, customer, producer, status="funded", others=others)
    _block(client, _admin(db), customer, cancel=True)
    db.expire_all()
    assert db.get(GroupBuy, gb.id).status == "open"
    assert db.query(GroupBuyCommit).filter_by(group_buy_id=gb.id).count() == 4


def test_a_group_with_no_pickup_time_is_over_two_weeks_after_its_deadline(
    client, db, customer
):
    producer, _owner = _business(db)
    gb = _join(db, customer, producer, status="funded")
    gb.pickup_starts_at = gb.pickup_ends_at = None
    gb.deadline = utc_now() - timedelta(days=13)
    db.commit()
    admin = _admin(db)
    assert _impact(client, admin, customer)["own_orders"] == 1
    gb.deadline = utc_now() - timedelta(days=15)
    db.commit()
    assert _impact(client, admin, customer)["own_orders"] == 0


def test_a_freed_place_is_not_offered_to_a_blocked_account(db, customer):
    producer, _owner = _business(db)
    gb = _group_buy(db, producer, [], status="open")
    db.add(GroupBuyWaitlist(group_buy_id=gb.id, user_id=customer.id, quantity=1))
    db.commit()
    assert capacity.offer_freed_place(db, gb, BackgroundTasks()) == 1
    db.rollback()
    customer.is_blocked = True
    db.commit()
    assert capacity.offer_freed_place(db, gb, BackgroundTasks()) == 0


@pytest.mark.parametrize(("price", "times"), [(120, 2), (None, 0)])
def test_the_event_owner_is_asked_to_return_a_payment(  # noqa: PLR0913
    client, db, customer, monkeypatch, price, times
):
    producer, _owner = _business(db)
    _signup(db, _event(db, producer, price=price), EMAIL)
    mails = []
    monkeypatch.setattr(
        registration_emails,
        "send_email",
        lambda to, subject, body, **kw: mails.append(body + kw["html"]),
    )
    _block(client, _admin(db), customer, cancel=True)
    [body] = mails
    assert body.count(registration_emails.OWNER_CANCEL_REFUND) == times  # text and html


def test_a_signup_under_an_unproved_address_is_not_hers(client, db):
    user = make_user(db, email=EMAIL, email_verified=False)
    producer, _owner = _business(db)
    reg = _signup(db, _event(db, producer), EMAIL)
    admin = _admin(db)
    assert _impact(client, admin, user)["own_orders"] == 0
    _block(client, admin, user, cancel=True)
    db.expire_all()
    assert db.get(Registration, reg.id).status == "registered"


def test_repeats_stop_with_every_block(client, db, flag_on, sent, customer):
    _order(client, Shop(db), sent, customer, repeat_weekly=True)
    admin = _admin(db)
    assert _impact(client, admin, customer)["own_repeats"] == 1
    _block(client, admin, customer)
    db.expire_all()
    assert db.query(ProductOrderRepeat).one().state == "stopped"
    assert db.query(ProductOrder).one().status != "cancelled"
    [told] = _mails(db, "order_repeat_stopped_business")
    assert "נחסם" not in told.subject + told.body
    [buyer] = _mails(db, "order_repeat_stopped_buyer")
    assert buyer.to_email == EMAIL


def test_an_account_blocked_before_makes_no_new_week(
    client, db, flag_on, sent, customer
):
    _order(client, Shop(db), sent, customer, repeat_weekly=True)
    customer.is_blocked = True
    db.commit()
    due = db.query(ProductOrderRepeat).one().last_slot_start + timedelta(minutes=1)
    assert rep.run_due(db, now=due).stopped == 1
    db.expire_all()
    assert db.query(ProductOrder).count() == 1
    assert db.query(ProductOrderRepeat).one().state == "stopped"


def test_lifting_a_block_cancels_nothing(client, db, customer, everything):
    admin = _admin(db)
    _block(client, admin, customer)
    assert _block(client, admin, customer, cancel=True)["orders_cancelled"] == 0
    db.expire_all()
    assert not customer.is_blocked
    assert db.query(RescueOrder).one().status == "reserved"


def test_a_group_already_counted_comes_off_the_bill(client, db, customer):
    """The group was counted unmarked, then its pickup was moved later: the
    blocked customer will not get it, so the business does not pay for it."""
    producer, _owner = _business(db)
    gb = _join(db, customer, producer, status="funded", others=["o1@example.com"])
    gb.pickup_ends_at = utc_now() + timedelta(days=3)
    db.commit()
    billing_ledger.record_group_buy_fulfilled(db, gb, gb.commits)
    db.commit()
    hers = db.query(GroupBuyCommit.id).filter_by(user_id=customer.id).scalar()
    _block(client, _admin(db), customer, cancel=True)
    rows = db.query(BillableEvent.source_id, BillableEvent.status).all()
    assert {s for i, s in rows if i == hers} == {"voided"}
    assert {s for i, s in rows if i != hers} == {"counted"}
