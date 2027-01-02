"""MEH-3180: a surprise bag and a group buy the business never marked.

Sapir, 25.12.2026: the same rule as an order (test_meh3180_unmarked_orders.py):
a reminder, two days, and then it counts; marking it later takes it off.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi import BackgroundTasks

from app import pricing
from app.models.billing import BillableEvent
from app.models.email_outbox import EmailOutbox
from app.models.models import (
    GroupBuy,
    GroupBuyCommit,
    ProducerLocation,
    RescueOffer,
    RescueOrder,
)
from app.services import group_buy_no_show, rescue_reads, rescue_writes, user_deletion
from app.services import billing_unmarked_orders as unmarked
from conftest import auth_header, make_user
from test_meh3180_unmarked_orders import (
    ENDED,
    RUN,
    charged_shop,
    counted,
    past_order,
)

COUNT_DAY = RUN + timedelta(days=2)


@pytest.fixture(autouse=True)
def switched_on(monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", True)
    monkeypatch.setattr(pricing, "CHARGING_FROM", date(2020, 1, 1))


@pytest.fixture
def shop(db):
    return charged_shop(db)


@pytest.fixture
def run(db, monkeypatch):
    """The daily run at `at`, and the mail leaves."""

    def at_time(at=RUN):
        monkeypatch.setattr(unmarked, "utc_now", lambda: at)
        result = unmarked.follow_up_unmarked_orders(db)
        db.query(EmailOutbox).filter(EmailOutbox.outcome != "sent").update(
            {"outcome": "sent", "sent_at": at}
        )
        db.commit()
        return result

    return at_time


_buyers = iter(range(10_000))


def buyer(db):
    return make_user(db, email=f"unmarked{next(_buyers)}@example.com")


def bag(db, shop, ended=ENDED, status="reserved", qty=1, created=None):
    location = db.query(ProducerLocation).filter_by(producer_id=shop.producer.id)
    point = location.first()
    if point is None:
        point = ProducerLocation(
            producer_id=shop.producer.id,
            kind="branch",
            is_primary=True,
            city="חיפה",
            address="הנביאים 10",
            lat=32.79,
            lng=34.98,
            location_precision="exact",
        )
        db.add(point)
        db.flush()
    offer = RescueOffer(
        producer_location_id=point.id,
        date=ended.date(),
        qty_total=4,
        qty_left=4 - qty,
        price_agorot=1500,
        pickup_start=ended - timedelta(hours=1),
        pickup_end=ended,
        cancel_until=ended - timedelta(hours=2),
    )
    db.add(offer)
    db.flush()
    order = RescueOrder(
        offer_id=offer.id,
        user_id=buyer(db).id,
        qty=qty,
        pickup_code="1234",
        status=status,
        created_at=created or ended - timedelta(hours=6),
    )
    db.add(order)
    db.commit()
    return order


def group(db, shop, quantities=(1, 3), **over):
    fields = {
        "producer_id": shop.producer.id,
        "title": "שמן זית מהבציר",
        "product_name": "שמן זית",
        "price_per_unit_regular": 100,
        "price_per_unit_group": 90,
        "min_participants": 2,
        "deadline": ENDED - timedelta(days=5),
        "pickup_starts_at": ENDED - timedelta(hours=2),
        "pickup_ends_at": ENDED,
        "pickup_note": "מהמשק",
        "status": "funded",
    }
    fields.update(over)
    row = GroupBuy(**fields)
    db.add(row)
    db.flush()
    for n, qty in enumerate(quantities):
        db.add(
            GroupBuyCommit(
                group_buy_id=row.id,
                user_id=buyer(db).id,
                quantity=qty,
                pickup_code=f"{n:04d}",
                created_at=fields["deadline"] - timedelta(days=1),
            )
        )
    db.commit()
    db.refresh(row)
    return row


def ids(group_buy):
    return {c.id for c in group_buy.commits}


def test_a_bag_is_reminded_then_counted_with_the_fixed_fee(db, shop, run):
    order = bag(db, shop, qty=2)
    assert run() == (1, 0)
    assert run(RUN + timedelta(days=1)) == (0, 0)
    assert counted(db) == set()
    assert run(COUNT_DAY) == (0, 1)
    (row,) = db.query(BillableEvent).all()
    assert (row.kind, row.source_id) == ("rescue_bag", order.id)
    assert (row.quantity, row.base_amount_agorot) == (2, 3000)
    db.refresh(order)
    assert order.status == "reserved"  # the business can still mark it
    assert run(RUN + timedelta(days=3)) == (0, 0)


def test_a_group_is_reminded_once_then_each_order_counts(db, shop, run):
    row = group(db, shop)
    assert run() == (1, 0)
    assert run(COUNT_DAY) == (0, 1)
    rows = db.query(BillableEvent).all()
    assert {r.source_id for r in rows} == ids(row)
    assert sorted((r.quantity, r.base_amount_agorot) for r in rows) == [
        (1, 9000),
        (3, 27000),
    ]
    db.refresh(row)
    assert row.status == "funded"
    assert run(RUN + timedelta(days=3)) == (0, 0)


@pytest.mark.parametrize("status", ["handed", "no_show", "cancelled"])
def test_a_marked_bag_is_left_alone(db, shop, run, status):
    bag(db, shop, status=status)
    assert run() == (0, 0)


@pytest.mark.parametrize("status", ["open", "cancelled", "fulfilled"])
def test_a_group_that_is_not_waiting_is_left_alone(db, shop, run, status):
    group(db, shop, status=status)
    assert run() == (0, 0)


def test_nothing_before_its_time(db, shop, run):
    bag(db, shop, ended=RUN + timedelta(hours=1))
    group(db, shop, pickup_ends_at=RUN + timedelta(hours=1))
    assert run() == (0, 0)


@pytest.mark.parametrize(
    "over",
    [
        {"pickup_ends_at": None, "pickup_starts_at": None},
        # The page shows no window to a group with delivery only.
        {"pickup_note": None, "delivery_note": "לחיפה"},
    ],
)
def test_a_group_with_no_pickup_time_is_asked_two_weeks_after_joining(
    db, shop, run, over
):
    group(db, shop, deadline=RUN - timedelta(days=13), **over)
    assert run() == (0, 0)
    assert run(RUN + timedelta(days=1, minutes=1)) == (1, 0)


def test_booked_before_the_approval_is_not_asked_about(db, shop, run):
    """No commission on it (business terms §4, «nochoice»), so nothing to remind."""
    before = datetime(2027, 2, 27, 10, tzinfo=UTC)
    bag(db, shop, created=before)
    row = group(db, shop)
    db.query(GroupBuyCommit).filter_by(group_buy_id=row.id).update(
        {"created_at": before}
    )
    db.commit()
    assert run() == (0, 0)


def test_nothing_while_the_switch_is_off(db, shop, run, monkeypatch):
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", False)
    bag(db, shop)
    group(db, shop)
    assert run() == (0, 0)


def test_the_text_waits_for_sapir():
    assert (
        "owner-approves-the-unmarked-bags-and-groups-email"
        in pricing.SWITCH_ON_BLOCKERS
    )


def test_one_email_names_all_three_and_how_to_mark_each(db, shop, run):
    past_order(db, shop)
    bag(db, shop, qty=2)
    group(db, shop)
    assert run() == (1, 0)
    (mail,) = db.query(EmailOutbox).all()
    assert "- 11.04.2027: הזמנת מוצרים אחת\n" in mail.body
    assert "- 11.04.2027: שני סלי הפתעה\n" in mail.body
    assert "- קבוצת הרכישה \"שמן זית מהבציר\", ההצטרפות נסגרה ב-06.04.2027\n" in mail.body
    for path in ("orders", "rescue", "group-buys"):
        assert f"/he/producer/dashboard/{path}\n" in mail.body
    assert "עד 14.04.2027 בשעה 09:20" in mail.body
    assert run(COUNT_DAY) == (0, 3)


def test_only_what_is_waiting_is_explained(db, shop, run):
    bag(db, shop)
    run()
    (mail,) = db.query(EmailOutbox).all()
    assert "- 11.04.2027: סל הפתעה אחד\n" in mail.body
    assert "הזמנות מוצרים" not in mail.body
    assert "קבוצות רכישה" not in mail.body


# --- marked later ---------------------------------------------------------------


def _lock(db, offer_id):
    return db.query(RescueOffer).filter_by(id=offer_id).with_for_update().one()


def test_a_bag_no_show_marked_late_takes_the_count_back(db, shop, run, monkeypatch):
    order = bag(db, shop)
    run()
    run(COUNT_DAY)
    assert counted(db) == {order.id}
    monkeypatch.setattr(rescue_writes, "utc_now", lambda: COUNT_DAY)
    rescue_writes.record_no_show(db, user=shop.owner, order_id=order.id, lock=_lock)
    assert counted(db) == set()


def test_a_bag_handed_late_keeps_one_row(db, shop, run):
    order = bag(db, shop)
    run()
    run(COUNT_DAY)
    order.offer.date = datetime(2026, 1, 1, tzinfo=UTC).date()
    db.commit()
    rescue_writes.hand_over(db, user=shop.owner, order_id=order.id, lock=_lock)
    assert db.query(BillableEvent).count() == 1
    assert counted(db) == {order.id}


def test_a_buyer_who_deletes_the_account_takes_the_bag_back(db, shop, run):
    order = bag(db, shop)
    run()
    run(COUNT_DAY)
    user_deletion.release_reserved_bags(db, order.user, BackgroundTasks())
    db.commit()
    assert counted(db) == set()


def test_one_customer_who_did_not_come_leaves_the_group_count(
    db, shop, run, monkeypatch
):
    row = group(db, shop)
    first, second = sorted(row.commits, key=lambda c: c.quantity)
    monkeypatch.setattr(group_buy_no_show, "utc_now", lambda: RUN)

    def no_show(commit):
        group_buy_no_show.mark(
            db,
            user=shop.owner,
            group_buy_id=row.id,
            commit_id=commit.id,
            outcome="no_show",
        )

    no_show(first)
    first_id, second_id = first.id, second.id
    run()
    run(COUNT_DAY)
    assert first_id not in counted(db)
    assert counted(db) == {second_id}
    no_show(second)
    assert counted(db) == set()
    # Nobody came: nothing left to ask about.
    assert run(RUN + timedelta(days=3)) == (0, 0)


@pytest.mark.parametrize("by", ["owner", "admin"])
@pytest.mark.parametrize(("to", "left"), [("cancelled", 0), ("fulfilled", 2)])
def test_a_group_marked_after_it_was_counted(client, db, shop, run, by, to, left):
    row = group(db, shop)
    run()
    run(COUNT_DAY)
    assert len(counted(db)) == 2
    if by == "owner":
        answer = client.patch(
            f"/group-buys/{row.id}/status",
            json={"status": to, "expected_status": "funded"},
            headers=auth_header(shop.owner),
        )
    else:
        admin = make_user(db, email="unmarked-admin@example.com", role="admin")
        db.commit()
        answer = client.patch(
            f"/admin/group-buys/{row.id}/status",
            params={"status": to},
            headers=auth_header(admin),
        )
    assert answer.status_code == 200, answer.text
    assert len(counted(db)) == left
    assert db.query(BillableEvent).count() == 2


# --- the owner's list -------------------------------------------------------------


@pytest.mark.parametrize(("on", "listed"), [(True, 1), (False, 0)])
def test_an_unmarked_past_bag_can_still_be_marked(db, shop, monkeypatch, on, listed):
    """The reminder sends the business to this screen."""
    monkeypatch.setattr(pricing, "UNMARKED_ORDERS_COUNT", on)
    past = bag(db, shop)
    bag(db, shop, status="handed")
    bag(db, shop, ended=ENDED - timedelta(days=60))
    rows = rescue_reads.business_orders_today(
        db, producer_id=shop.producer.id, today=RUN.date()
    )
    assert [r["id"] for r in rows] == [past.id][:listed]


def test_today_comes_before_what_is_left_from_yesterday(db, shop):
    past = bag(db, shop)
    today = bag(db, shop, ended=RUN)
    rows = rescue_reads.business_orders_today(
        db, producer_id=shop.producer.id, today=RUN.date()
    )
    assert [r["id"] for r in rows] == [today.id, past.id]
