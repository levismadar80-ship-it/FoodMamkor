"""MEH-4467: rules of an order's moves that no test held.

Found by planting faults in product_order_state.py and
product_order_actions.py (mutmut): each test here fails on a fault that every
other test let through. The rules: what a refused move answers, which mark an
undo goes back to, the exact last moment of an answer, the business lock taken
before the order, and the hour no business that keeps Shabbat can agree to.
"""

import uuid
from datetime import UTC, datetime, time, timedelta

import pytest
from fastapi import HTTPException
from sqlalchemy import exc, text
from sqlalchemy.orm import Session

from app.models.models import Producer
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderItem,
)
from app.services import product_order_actions as actions
from app.services import product_order_handover as handover
from app.services import product_order_state as state
from app.services.product_order_clock import active_deadline, as_utc
from app.services.product_order_paid import (
    CUSTOMER_BLOCKED_NOTE,
    OWED_HANDED_SINCE,
    cancelled_after_paying,
    cancelled_by_us,
    is_owed,
    only_unpaid,
    with_logged_payment,
)
from app.services.product_order_slots import Slot
from app.services.product_order_state import Actor, InvalidTransition
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from tests.conftest import make_user
from tests.test_meh3263_order_route import Shop, stored_order

BUSINESS = Actor("business")
BUYER = Actor("customer")
TUESDAY, WEDNESDAY, SATURDAY = 1, 2, 5  # date.weekday()


def _next(weekday: int) -> datetime:
    """08:00 Israel on that weekday, at least two days ahead, naive UTC."""
    day = israel_today() + timedelta(days=2)
    day += timedelta(days=(weekday - day.weekday()) % 7)
    start = datetime.combine(day, time(8), tzinfo=ISRAEL_TZ)
    return start.astimezone(UTC).replace(tzinfo=None)


def _day_order(db, shop, status="pending", weekday=SATURDAY, **over):
    start = _next(weekday)
    over = {"time_coordinated": True, "slot_start": start, **over}
    return stored_order(db, shop, status, slot_end=start + timedelta(hours=12), **over)


def _logged(db, order, was, to, minutes_ago):
    db.add(
        ProductOrderEvent(
            order_id=order.id,
            from_status=was,
            to_status=to,
            actor="business",
            created_at=utc_now() - timedelta(minutes=minutes_ago),
        )
    )
    db.commit()


# --- a refused move says why --------------------------------------------------


def test_a_refused_move_carries_its_sentence():
    refused = InvalidTransition("כך וכך", forbidden=True)
    assert (str(refused), refused.detail) == ("כך וכך", "כך וכך")
    assert refused.forbidden


def test_each_refused_move_is_the_right_kind_of_no(db):
    """«Not from here» and «not you» are two answers: 409 and 403."""
    shop = Shop(db)
    for was, to, actor, said, forbidden in [
        ("cancelled", "confirmed", BUSINESS, state.INVALID_TRANSITION_DETAIL, False),
        ("pending", "sent", BUSINESS, state.INVALID_TRANSITION_DETAIL, False),
        (
            "pending",
            "confirmed",
            Actor("robot"),
            state.INVALID_TRANSITION_DETAIL,
            False,
        ),
        ("pending", "confirmed", BUYER, state.ACTOR_NOT_ALLOWED_DETAIL, True),
    ]:
        order = stored_order(db, shop, was)
        with pytest.raises(InvalidTransition) as refused:
            state.apply_transition(db, order, to, actor)
        assert (refused.value.detail, refused.value.forbidden) == (said, forbidden)
        assert order.status == was


@pytest.mark.parametrize(
    ("fulfilment", "allowed"),
    [("delivery", False), ("shipping", False), ("pickup", True)],
)
def test_only_an_order_to_collect_can_be_ready(db, fulfilment, allowed):
    order = stored_order(db, Shop(db), "confirmed", fulfilment=fulfilment)
    if allowed:
        state.apply_transition(db, order, "ready", BUSINESS)
        assert order.status == "ready"
        return
    with pytest.raises(InvalidTransition) as refused:
        state.apply_transition(db, order, "ready", BUSINESS)
    assert refused.value.detail == state.READY_NOT_FOR_DELIVERY_DETAIL
    # The same order does go out, straight to handed.
    state.apply_transition(db, order, "handed", BUSINESS)
    assert order.handed_at is not None and order.closed_at == order.handed_at


def test_the_log_says_who_moved_the_order_and_why(db):
    shop = Shop(db)
    owner = Actor("business", shop.owner.id)
    order = stored_order(db, shop)
    event = state.apply_transition(db, order, "confirmed", owner, "עד הצהריים")
    db.commit()
    assert (event.from_status, event.to_status) == ("pending", "confirmed")
    assert (event.actor, event.actor_user_id) == ("business", shop.owner.id)
    assert event.note == "עד הצהריים"
    assert order.closed_at is None and order.handed_at is None


def test_the_messages_of_a_move_know_who_moved_it_from_where_and_why(db, monkeypatch):
    """They choose the words by it: a buyer's cancel and a business's read apart."""
    shop, told, no_shows = Shop(db), [], []

    def on_status(_db, order, *move, from_status=None):
        told.append((order.id, from_status, *move))

    monkeypatch.setattr(state.outbox, "on_status", on_status)
    monkeypatch.setattr(
        state.no_show_email, "owe_no_show", lambda _db, order: no_shows.append(order.id)
    )
    order = stored_order(db, shop)
    buyer = make_user(db, email="buyer-log@example.com")
    born = state.record_created(db, order, Actor("customer", buyer.id))
    assert (born.from_status, born.to_status) == (None, "pending")
    assert (born.actor, born.actor_user_id) == ("customer", buyer.id)
    state.apply_transition(db, order, "confirmed", BUSINESS, "עד הצהריים")
    assert no_shows == []
    state.apply_transition(db, order, "no_show", BUSINESS)
    assert no_shows == [order.id]
    assert told == [
        (order.id, None, "pending", "customer", None),
        (order.id, "pending", "confirmed", "business", "עד הצהריים"),
        (order.id, "confirmed", "no_show", "business", None),
    ]


def test_only_a_waiting_order_is_born(db):
    with pytest.raises(InvalidTransition) as refused:
        state.record_created(db, stored_order(db, Shop(db), "confirmed"), BUYER)
    assert refused.value.args[0] == state.INVALID_TRANSITION_DETAIL


# --- what is still owed, and what was already paid ----------------------------


def test_an_order_is_owed_from_the_day_owed_orders_are_counted(db):
    shop, first = Shop(db), OWED_HANDED_SINCE
    owed = {
        ("pending", None, None): False,
        ("confirmed", None, None): True,
        ("ready", None, None): True,
        ("confirmed", None, first): False,  # marked paid
        ("handed", first, None): True,
        ("handed", first - timedelta(seconds=1), None): False,
        ("handed", None, None): False,
        ("cancelled", first, None): False,
    }
    for (status, handed_at, paid_at), expected in owed.items():
        order = stored_order(db, shop, status, handed_at=handed_at, paid_at=paid_at)
        assert is_owed(order) is expected, (status, handed_at, paid_at)
    # The list a business filters by «owed» is the same orders.
    listed = only_unpaid(db.query(ProductOrder)).count()
    assert listed == sum(owed.values())


def test_only_the_sites_own_cancel_is_a_blocked_buyer(db):
    shop = Shop(db)

    def order_with(to, actor, note):
        order = stored_order(db, shop, "cancelled")
        db.add(
            ProductOrderEvent(
                order_id=order.id,
                from_status="confirmed",
                to_status=to,
                actor=actor,
                note=note,
            )
        )
        db.commit()
        return cancelled_by_us(order)

    assert order_with("cancelled", "system", CUSTOMER_BLOCKED_NOTE)
    assert not order_with("cancelled", "business", CUSTOMER_BLOCKED_NOTE)
    assert not order_with("cancelled", "system", "הזמנה כפולה")
    assert not order_with("confirmed", "system", CUSTOMER_BLOCKED_NOTE)


def test_paid_and_then_cancelled_needs_all_three(db):
    """Cancelled, taken on before that, and money marked or logged."""
    shop, then = Shop(db), utc_now() - timedelta(days=1)

    def paid(status="cancelled", logged=False, info=None, **over):
        order = stored_order(db, shop, status, **over)
        return cancelled_after_paying(order, info, logged)

    assert paid(confirmed_at=then, paid_at=then)
    assert paid(confirmed_at=then, logged=True)
    # Nothing marked, but money was asked for ahead: then, or today.
    assert paid(confirmed_at=then, prepay_timing="advance")
    assert paid(confirmed_at=then, info={"timing": "deposit"})
    assert not paid(confirmed_at=then)
    assert not paid(paid_at=then)
    assert not paid("confirmed", confirmed_at=then, paid_at=then)


def test_a_logged_payment_is_found_where_the_buyer_is_told_of_it(db):
    # A refund on a cancelled one, what is left to pay on one taken on. No one is told on the last.
    shop = Shop(db)
    orders = [stored_order(db, shop, s) for s in ("cancelled", "cancelled", "ready", "declined")]
    for order in orders[1:]:
        db.add(
            ProductOrderPayment(
                order_id=order.id,
                amount_agorot=1000,
                method="cash",
                paid_on=israel_today(),
            )
        )
    db.commit()
    logged = with_logged_payment(db, orders)
    assert logged == {orders[1].id: 1000, orders[2].id: 1000}


def test_the_count_before_hiding_a_business_is_of_its_waiting_orders(db):
    shop, other = Shop(db), Shop(db)
    for status in ("pending", "change_proposed", "confirmed", "cancelled"):
        stored_order(db, shop, status)
    stored_order(db, other)
    assert actions.count_unaccepted_orders(db, shop.producer.id) == 2


# --- until when the buyer may cancel ------------------------------------------

_SLOT = datetime(2026, 12, 20, 10, 0, tzinfo=UTC)
_PROPOSED = _SLOT + timedelta(days=1)
_HOUR = _SLOT + timedelta(hours=5)


@pytest.mark.parametrize(
    ("status", "over", "last"),
    [
        ("pending", {}, _SLOT),
        ("confirmed", {}, _SLOT),
        # Not agreed yet: the proposed time counts, not the first one.
        ("change_proposed", {"proposed_slot_start": _PROPOSED}, _PROPOSED),
        ("change_proposed", {}, _SLOT),
        # A leftover proposal says nothing about an agreed order.
        ("confirmed", {"proposed_slot_start": _PROPOSED}, _SLOT),
        # A day order: its agreed hour, and no moment to show before there is one.
        ("confirmed", {"time_coordinated": True, "handover_start": _HOUR}, _HOUR),
        (
            "change_proposed",
            {
                "time_coordinated": True,
                "handover_start": _HOUR,
                "proposed_slot_start": _PROPOSED,
            },
            _HOUR,
        ),
        ("pending", {"time_coordinated": True}, None),
        ("ready", {}, None),
        ("cancelled", {}, None),
    ],
)
def test_the_last_moment_to_cancel(status, over, last):
    order = ProductOrder(status=status, slot_start=_SLOT, **over)
    if last is None:
        assert actions.cancel_until(order, 24, _SLOT - timedelta(days=9)) is None
        return
    until = last - timedelta(hours=24)
    assert actions.cancel_until(order, 24, until) == until
    assert actions.cancel_until(order, 24, until + timedelta(seconds=1)) is None


@pytest.mark.parametrize(
    ("status", "on_time", "late"),
    [
        ("pending", True, True),
        ("change_proposed", True, True),
        ("confirmed", True, False),
        ("ready", False, False),
        ("handed", False, False),
    ],
)
def test_who_can_still_cancel(status, on_time, late):
    order = ProductOrder(status=status, slot_start=_SLOT)
    until = _SLOT - timedelta(hours=24)
    assert actions.buyer_can_cancel(order, 24, until) is on_time
    assert actions.buyer_can_cancel(order, 24, until + timedelta(seconds=1)) is late


# --- the four digits at the counter -------------------------------------------


def _next_codes(monkeypatch, *codes):
    left = iter(codes)
    monkeypatch.setattr(actions.secrets, "randbelow", lambda _all: next(left))


def test_a_pickup_code_is_free_among_this_businesss_open_orders(db, monkeypatch):
    """Two open orders with one code would hand a buyer someone else's bag.
    Another business's code, or one of an order that is over, is free."""
    shop, other = Shop(db), Shop(db)
    stored_order(db, shop, "confirmed", pickup_code="0007")
    stored_order(db, other, "confirmed", pickup_code="0008")
    stored_order(db, shop, "handed", pickup_code="0009")
    for draws, given in (((7, 8), "0008"), ((7, 9), "0009")):
        order = stored_order(db, shop)
        _next_codes(monkeypatch, *draws)
        actions.assign_pickup_code(db, order)
        assert order.pickup_code == given
    # Its own code does not stand in its way, also once it is confirmed.
    order.status = "confirmed"
    db.commit()
    _next_codes(monkeypatch, 9)
    actions.assign_pickup_code(db, order)
    assert order.pickup_code == "0009"


def test_when_every_code_is_taken_it_says_so(db, monkeypatch):
    shop = Shop(db)
    monkeypatch.setattr(actions, "_ALL_CODES", 1)
    stored_order(db, shop, "confirmed")  # an open order with no code takes none
    order = stored_order(db, shop)
    actions.assign_pickup_code(db, order)
    assert order.pickup_code == "0000"
    order.status = "confirmed"
    db.commit()
    with pytest.raises(HTTPException) as full:
        actions.assign_pickup_code(db, stored_order(db, shop))
    assert (full.value.status_code, full.value.detail) == (
        409,
        actions.NO_CODES_DETAIL,
    )


def test_a_no_show_before_the_hour_is_a_409(db):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")  # agreed for tomorrow
    with pytest.raises(HTTPException) as early:
        actions.business_no_show(db, order.id, actions.Actor("business", shop.owner.id))
    assert (early.value.status_code, early.value.detail) == (
        409,
        actions.TOO_EARLY_NO_SHOW_DETAIL,
    )


def test_a_parcel_cannot_be_marked_as_not_collected(db):
    """Nobody comes for a parcel, however long ago its day was."""
    shop = Shop(db)
    past = utc_now() - timedelta(days=2)
    parcel = stored_order(
        db,
        shop,
        "confirmed",
        fulfilment="shipping",
        slot_start=past,
        slot_end=past + timedelta(hours=1),
    )
    with pytest.raises(HTTPException) as refused:
        actions.business_no_show(
            db, parcel.id, actions.Actor("business", shop.owner.id)
        )
    assert (refused.value.status_code, refused.value.detail) == (
        409,
        actions.SHIPPING_NO_SHOW_DETAIL,
    )


def test_an_order_that_is_gone_is_a_404(db):
    with pytest.raises(HTTPException) as gone:
        actions.lock_order(db, uuid.uuid4())
    assert (gone.value.status_code, gone.value.detail) == (
        404,
        actions.NOT_FOUND_DETAIL,
    )


def test_with_no_settings_an_order_may_be_cancelled_until_it_starts(db):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed", cancel_cutoff_hours=None)
    db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).delete()
    db.commit()
    assert actions.cutoff_hours(db, order) == 0


# --- a refused undo says why --------------------------------------------------


def test_a_refused_undo_says_why(db):
    shop = Shop(db)
    order = stored_order(db, shop, "confirmed")
    with pytest.raises(InvalidTransition) as not_marked:
        state.reopen_no_show(db, order, BUSINESS)
    assert not_marked.value.detail == state.INVALID_TRANSITION_DETAIL
    assert not not_marked.value.forbidden

    marked = stored_order(db, shop, "no_show")
    _logged(db, marked, "confirmed", "no_show", 5)
    with pytest.raises(InvalidTransition) as by_buyer:
        state.reopen_no_show(db, marked, BUYER)
    assert by_buyer.value.detail == state.ACTOR_NOT_ALLOWED_DETAIL
    assert actions._refused_move(by_buyer.value).status_code == 403

    erased = stored_order(
        db, shop, "no_show", customer_name=state.DELETED_BUYER_NAME, customer_phone=""
    )
    with pytest.raises(InvalidTransition) as deleted:
        state.reopen_no_show(db, erased, BUSINESS)
    assert deleted.value.detail == state.INVALID_TRANSITION_DETAIL

    unlogged = stored_order(db, shop, "no_show")
    with pytest.raises(InvalidTransition) as no_mark:
        state.reopen_no_show(db, unlogged, BUSINESS)
    assert no_mark.value.detail == state.INVALID_TRANSITION_DETAIL
    assert marked.status == erased.status == unlogged.status == "no_show"


# --- an undo goes back to where this order's last mark came from --------------


def test_an_undo_reads_this_orders_last_mark(db):
    """The last mark decides: not the first one, not a later row of the log
    that is no mark, and not another order's."""
    shop = Shop(db)
    order = stored_order(db, shop, "no_show", customer_phone="")
    _logged(db, order, "confirmed", "no_show", 30)
    _logged(db, order, "ready", "no_show", 10)
    _logged(db, order, "no_show", "confirmed", 1)
    _logged(db, stored_order(db, shop, "no_show"), "confirmed", "no_show", 0)

    state.reopen_no_show(db, order, BUSINESS)
    assert order.status == "ready"


# --- the last moment of an answer ---------------------------------------------


def test_a_request_is_too_late_from_the_minute_its_slot_begins(db, monkeypatch):
    order = stored_order(db, Shop(db))
    begins = order.slot_start
    monkeypatch.setattr(actions, "utc_now", lambda: begins)
    with pytest.raises(HTTPException) as late:
        actions.business_confirm(db, order.id, BUSINESS, None)
    assert late.value.status_code == 409
    assert late.value.detail == actions.SLOT_PASSED_DETAIL


@pytest.mark.parametrize("whole_day", [False, True])
def test_a_proposal_is_too_late_from_the_minute_it_begins(db, monkeypatch, whole_day):
    """A day order's proposal ends at the hour it carries, not when its day starts."""
    order = _day_order(db, Shop(db), "change_proposed", time_coordinated=whole_day)
    begins = order.slot_start
    if whole_day:
        begins += timedelta(hours=4)
        order.handover_start = begins
        order.handover_end = begins + timedelta(hours=1)
        db.commit()
    monkeypatch.setattr(actions, "utc_now", lambda: begins)
    with pytest.raises(HTTPException) as late:
        actions.buyer_accept_change(db, order, BUYER)
    assert late.value.status_code == 409
    assert late.value.detail == actions.PROPOSAL_PASSED_DETAIL

    monkeypatch.setattr(actions, "utc_now", lambda: begins - timedelta(minutes=1))
    assert actions.buyer_accept_change(db, order, BUYER).status == "confirmed"


def test_a_custom_request_with_no_price_is_never_accepted(db):
    order = stored_order(db, Shop(db), "change_proposed", is_custom=True, guests=20)
    with pytest.raises(HTTPException) as refused:
        actions.buyer_accept_change(db, order, BUYER)
    assert refused.value.status_code == 409
    assert refused.value.detail == actions.CUSTOM_NEEDS_PRICE_DETAIL


# --- the business is locked first, and it is the right one --------------------


def test_each_answer_locks_the_orders_own_business(db, monkeypatch):
    shops = [Shop(db), Shop(db)]
    locked = []
    lock = actions.lock_business

    def seen(session, producer_id):
        locked.append(producer_id)
        lock(session, producer_id)

    monkeypatch.setattr(actions, "lock_business", seen)
    for shop in shops:
        proposed = stored_order(db, shop, "change_proposed")
        actions.buyer_accept_change(db, proposed, BUYER)
        actions.business_confirm(db, stored_order(db, shop).id, BUSINESS, None)
        actions.business_propose_change(
            db, stored_order(db, shop).id, BUSINESS, None, 6000, "עדכון מחיר"
        )
    assert locked == [shop.producer.id for shop in shops for _ in range(3)]


def test_the_lock_holds_that_business_and_no_other(db):
    """Two businesses answer at once; two answers of one business wait in line."""
    mine, other = Shop(db).producer.id, Shop(db).producer.id
    actions.lock_business(db, mine)
    with Session(db.get_bind()) as second:
        second.execute(text("SET LOCAL lock_timeout = '200ms'"))
        actions.lock_business(second, other)
        # An order may still be added to the business meanwhile: the lock is
        # the weaker one, which a foreign key's own check passes.
        second.query(Producer.id).filter(Producer.id == mine).with_for_update(
            read=True, key_share=True
        ).first()
        with pytest.raises(exc.OperationalError):
            actions.lock_business(second, mine)
    db.rollback()


def _held(db, model, row_id):
    """Whether another session is refused the lock a new order would take."""
    with Session(db.get_bind()) as second:
        try:
            second.query(model.id).filter(model.id == row_id).with_for_update(
                nowait=True, key_share=True
            ).first()
        except exc.OperationalError:
            return True
    return False


def test_an_undo_and_a_closing_hold_the_business_they_act_on(db):
    """A new order waits for them; another business's order does not."""
    shop, other = Shop(db), Shop(db)
    past = utc_now() - timedelta(hours=3)
    missed = stored_order(
        db, shop, "confirmed", slot_start=past, slot_end=past + timedelta(hours=1)
    )
    actions.business_no_show(db, missed.id, BUSINESS)
    db.commit()
    waiting, theirs = stored_order(db, shop), stored_order(db, other, "confirmed")

    for act in (
        lambda: actions.business_undo_no_show(db, missed.id, BUSINESS),
        lambda: actions.release_unaccepted_orders(db, shop.producer.id),
    ):
        act()
        assert _held(db, Producer, shop.producer.id)
        assert not _held(db, Producer, other.producer.id)
        db.rollback()

    # One order closed, and the other business's accepted one is not counted.
    assert actions.release_unaccepted_orders(db, shop.producer.id) == (1, False)
    assert (waiting.status, theirs.status) == ("cancelled", "confirmed")


# --- a business that keeps Shabbat agrees to no hour on it --------------------


@pytest.mark.parametrize("observant", [True, False])
def test_only_a_business_that_keeps_shabbat_is_refused_an_hour_on_it(db, observant):
    shop = Shop(db, shabbat_observant=observant)
    Shop(db, shabbat_observant=not observant)  # another business's choice is its own
    hour = (time(11), time(12))
    order = _day_order(db, shop)

    if not observant:
        assert actions.preview_business_handover(db, order, hour) is not None
        assert (
            actions.business_confirm(db, order.id, BUSINESS, None, hour).status
            == "confirmed"
        )
        return
    with pytest.raises(HTTPException) as shown:
        actions.preview_business_handover(db, order, hour)
    with pytest.raises(HTTPException) as sent:
        actions.business_confirm(db, order.id, BUSINESS, None, hour)
    assert shown.value.detail == sent.value.detail == handover.HANDOVER_REST_DETAIL


def test_the_preview_is_on_the_day_that_is_proposed(db):
    """Not on the order's own day: the owner reads it before she sends it."""
    order = _day_order(db, Shop(db), weekday=TUESDAY)
    proposed = _next(WEDNESDAY) + timedelta(days=7)
    window = actions.preview_business_handover(
        db, order, (time(11), time(12)), on_slot=proposed
    )
    assert window is not None
    assert window[0].astimezone(ISRAEL_TZ).date() == proposed.date()


# --- a new hour is one the business offers for this very order ----------------


def _propose(db, order, slot):
    return actions.business_propose_change(
        db, order.id, BUSINESS, slot, None, "שעה אחרת"
    )


def test_a_new_hour_fits_how_where_and_what_was_ordered(db, monkeypatch):
    """Same way of getting it, same place, and no alcohol in the night hours."""
    shop = Shop(db)
    start = _next(TUESDAY)

    def offered(**over):
        slot = Slot(
            **{
                "start": start,
                "end": start + timedelta(hours=1),
                "fulfilment": "delivery",
                "alcohol_ok": True,
                "zone_name": "צפון",
                **over,
            }
        )
        monkeypatch.setattr(actions, "offered_slots", lambda *_, **__: [slot])

    def order_with(alcohol):
        order = stored_order(db, shop, fulfilment="delivery", delivery_zone_name="צפון")
        db.add(
            ProductOrderItem(
                order_id=order.id,
                name="יין",
                qty=1,
                unit_price_agorot=5600,
                contains_alcohol=alcohol,
            )
        )
        db.commit()
        return order

    offered()
    assert _propose(db, order_with(alcohol=True), start).proposed_slot_start == start
    offered(alcohol_ok=False)
    assert _propose(db, order_with(alcohol=False), start).proposed_slot_start == start

    for wrong, alcohol in [
        ({"alcohol_ok": False}, True),
        ({"fulfilment": "pickup"}, False),
        ({"zone_name": "דרום"}, False),
    ]:
        offered(**wrong)
        order = order_with(alcohol)
        with pytest.raises(HTTPException) as refused:
            _propose(db, order, start)
        assert refused.value.detail == actions.PROPOSED_SLOT_DETAIL, wrong
        assert order.status == "pending"


def test_a_day_orders_new_hour_is_on_the_proposed_day(db, monkeypatch):
    order = _day_order(db, Shop(db), weekday=TUESDAY)
    start = _next(WEDNESDAY) + timedelta(days=7)
    slot = Slot(start, start + timedelta(hours=12), "pickup", alcohol_ok=True)
    monkeypatch.setattr(actions, "offered_slots", lambda *_, **__: [slot])
    actions.business_propose_change(
        db, order.id, BUSINESS, start, None, "יום אחר", (time(11), time(12))
    )
    assert order.handover_start == start.replace(tzinfo=UTC) + timedelta(hours=3)


def test_a_proposed_day_may_be_a_shabbat_but_not_its_hours(db, monkeypatch):
    order = _day_order(db, Shop(db, shabbat_observant=True), weekday=TUESDAY)
    start = _next(SATURDAY)
    slot = Slot(start, start + timedelta(hours=12), "pickup", alcohol_ok=True)
    monkeypatch.setattr(actions, "offered_slots", lambda *_, **__: [slot])
    with pytest.raises(HTTPException) as refused:
        actions.business_propose_change(
            db, order.id, BUSINESS, start, None, "יום אחר", (time(11), time(12))
        )
    assert refused.value.detail == handover.HANDOVER_REST_DETAIL


@pytest.mark.parametrize(("proposed", "final"), [(None, 5600), (6000, 6000)])
def test_the_buyer_agrees_to_the_price_she_was_shown(db, proposed, final):
    order = stored_order(
        db, Shop(db), "change_proposed", proposed_total_agorot=proposed
    )
    assert actions.buyer_accept_change(db, order, BUYER).final_total_agorot == final


def test_a_proposal_waits_for_its_answer_until_the_hour_it_carries(db, monkeypatch):
    """Or for the answer window, when that ends first."""
    shop = Shop(db)
    order = _day_order(db, shop, weekday=TUESDAY)
    morning = order.slot_start + timedelta(hours=1)
    monkeypatch.setattr(actions, "utc_now", lambda: morning)
    hour = (time(11), time(12))
    actions.business_propose_change(db, order.id, BUSINESS, None, None, "שעה", hour)
    assert as_utc(order.expires_at) == as_utc(order.handover_start)

    far = morning + timedelta(days=21)
    later = stored_order(db, shop, slot_start=far, slot_end=far + timedelta(hours=1))
    actions.business_propose_change(db, later.id, BUSINESS, None, 6000, "מחיר")
    window = actions.PROPOSAL_ANSWER_WINDOW.total_seconds() / 3600
    assert as_utc(later.expires_at) == as_utc(active_deadline(morning, window))
    # The log keeps what the business wrote to her.
    db.commit()
    assert [event.note for event in later.events] == ["מחיר"]
