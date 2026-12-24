"""MEH-3180: the admin's list of things worth a look (Sapir, 24/12/2026).

It informs and binds nobody, so the tests pin what gets a business listed, and
that an ordinary cancel, someone else's cancel or a test business does not.
"""

from datetime import timedelta
from uuid import uuid4

import pytest

from app.models.billing import BillableEvent
from app.models.product_orders import ProductOrder, ProductOrderEvent
from app.services import billing_signals
from app.utils.clock import israel_today, utc_now
from conftest import auth_header, make_producer, make_user
from tests.test_meh3263_order_route import Shop, stored_order

URL = "/admin/billing/signals"
DAY = timedelta(days=1)


def order(db, shop, status, *, by=None, ago=3 * DAY, answer=None, **over):
    """A site order accepted before its time, `ago` back, and how it ended."""
    now = utc_now()
    fields = {
        "slot_start": now - ago,
        "slot_end": now - ago + timedelta(hours=1),
        "confirmed_at": now - ago - DAY,
        "closed_at": now - ago,
        "buyer_answer": answer,
        "buyer_answer_at": now if answer else None,
    }
    row = stored_order(db, shop, status, **{**fields, **over})
    if by:
        db.add(
            ProductOrderEvent(
                order_id=row.id, from_status="confirmed", to_status=status, actor=by
            )
        )
        db.commit()
    return row


def ledger(db, producer, *, status="counted", voided_at=None, at=None):
    db.add(
        BillableEvent(
            producer_id=producer.id,
            source_id=uuid4(),
            price_list_version=1,
            kind="event_registration",
            occurred_at=at or utc_now() - DAY,
            base_amount_agorot=10000,
            status=status,
            voided_at=voided_at,
        )
    )
    db.commit()


def listed(db):
    return {r["name"]: r for r in billing_signals.signals(db)["rows"]}


def test_nothing_to_look_at(db):
    order(db, Shop(db), "handed", answer="received")
    assert billing_signals.signals(db) == {"days": 90, "rows": []}


def test_what_is_counted_about_orders(db):
    shop = Shop(db)
    order(db, shop, "handed", answer="paid_more")
    order(db, shop, "confirmed", answer="not_received")
    order(db, shop, "cancelled", by="business", answer="received")
    order(db, shop, "cancelled", by="business")
    order(db, shop, "no_show", by="business")
    order(db, shop, "no_show", by="business", answer="came")
    (row,) = billing_signals.signals(db)["rows"]
    seen = {k: v for k, v in row.items() if k not in ("producer_id", "name")}
    assert seen == {
        "accepted_orders": 6,
        "cancelled_orders": 2,
        "no_shows": 2,
        "contested_no_shows": 1,
        "not_received": 1,
        "paid_more": 1,
        "received_though_cancelled": 1,
        "deleted_items": 0,
        "deleted_sign_ups": 0,
        "shares_contact_with": [],
    }


@pytest.mark.parametrize(
    "over",
    [
        {"by": "customer"},
        {"by": "business", "confirmed_at": None},  # never accepted
        {"by": "business", "source": "owner"},  # the business wrote it in itself
        {"by": "business", "ago": 91 * DAY},
        {"by": "business", "ago": -DAY},  # its time is still ahead
    ],
)
def test_a_cancel_that_says_nothing_about_the_business(db, over):
    order(db, Shop(db), "cancelled", **over)
    assert listed(db) == {}


def test_a_deleted_event_is_told_from_single_cancelled_sign_ups(db):
    one, two = make_producer(db, name="סדנת לחם"), make_producer(db, name="משק")
    now = utc_now()
    for _ in range(3):  # deleting the event voids all of them at once
        ledger(db, one, status="voided", voided_at=now - DAY)
    for hours in range(3):  # three people cancelled, each by herself
        ledger(db, two, status="voided", voided_at=now - timedelta(hours=hours + 1))
    rows = listed(db)
    assert set(rows) == {"סדנת לחם"}
    assert rows["סדנת לחם"]["deleted_items"] == 1
    assert rows["סדנת לחם"]["deleted_sign_ups"] == 3


def test_a_real_delete_is_seen(db):
    """The rule above rests on how the ledger voids a deleted item; this drives
    that writer, so a change there fails here."""
    from app.models.events import Event, Registration
    from app.services import billing_ledger

    producer = make_producer(db, name="סדנת לחם")
    event = Event(
        producer_id=producer.id,
        title="אפייה",
        category="workshop",
        event_date=israel_today() + 5 * DAY,
    )
    db.add(event)
    db.flush()
    for n in range(2):
        sign_up = Registration(
            event_id=event.id,
            name="דנה",
            phone="0500000000",
            email=f"s{n}@example.com",
            cancel_token=f"signals-fixture-{n}",
        )
        db.add(sign_up)
        db.flush()
        db.add(
            BillableEvent(
                producer_id=producer.id,
                source_id=sign_up.id,
                price_list_version=1,
                kind="event_registration",
            )
        )
    db.commit()
    billing_ledger.void_item_registrations(db, event, kind="event_registration")
    db.commit()
    assert listed(db)["סדנת לחם"]["deleted_items"] == 1


def pair(db, *sellers):
    first, second = make_producer(db, name="משק א"), make_producer(db, name="משק ב")
    first.phone = second.phone = "0521234987"
    db.commit()
    for business in (first, second)[: len(sellers)]:
        ledger(db, business)
    return first, second


def test_two_sellers_with_one_phone_name_each_other(db):
    pair(db, "a", "b")
    rows = listed(db)
    assert rows["משק א"]["shares_contact_with"] == ["משק ב"]
    assert rows["משק ב"]["shares_contact_with"] == ["משק א"]


def test_a_shared_phone_where_only_one_sells_is_not_listed(db):
    pair(db, "a")
    ledger(db, make_producer(db, name="משק ג"))
    assert listed(db) == {}


def test_a_test_business_is_left_out(db):
    shop = Shop(db)
    order(db, shop, "cancelled", by="business")
    assert len(listed(db)) == 1
    shop.producer.is_test = True
    db.commit()
    assert listed(db) == {}


def test_the_most_to_look_at_comes_first(db):
    few, many = Shop(db), Shop(db)
    few.producer.name, many.producer.name = "א", "ב"
    order(db, few, "cancelled", by="business")
    for _ in range(2):
        order(db, many, "cancelled", by="business")
    assert [r["name"] for r in billing_signals.signals(db)["rows"]] == ["ב", "א"]


def test_only_an_admin_reads_it_and_it_names_no_customer(client, db):
    shop = Shop(db)
    order(db, shop, "cancelled", by="business", customer_name="נועה ברק")
    assert client.get(URL).status_code == 401
    assert client.get(URL, headers=shop.headers).status_code == 403
    admin = make_user(db, role="admin", email="a@example.com")
    res = client.get(URL, headers=auth_header(admin))
    assert res.status_code == 200, res.text
    assert len(res.json()["rows"]) == 1
    assert "נועה" not in res.text
    assert str(db.query(ProductOrder.customer_phone).scalar()) not in res.text
