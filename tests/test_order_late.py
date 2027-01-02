"""«מתעכבים?» (MEH-4035): POST /producers/me/product-orders/{id}/late.

Cells: a later hour moves the hand-over and keeps the slot, the window's
length and the first hour; a second delay keeps the first and tells the buyer
again; an earlier hour, the same hour, another day, a waiting, ready or closed
order, a parcel and a day order with no hour are refused; «מוכנה» still goes
out after the old window ended; no-show waits for the new hour; staff can,
another business cannot; a guest is owed no email.
"""

from datetime import datetime, time, timedelta

import pytest

from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.services import product_order_actions as actions
from app.services import product_order_outbox as outbox
from app.services.product_order_late import write_late
from app.services.product_order_feed import order_window
from app.services.product_order_history import order_history
from app.services.product_order_news import still_relevant
from app.services.product_order_state import Actor
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixture
    Shop,
    flag_on,
    stored_order,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import auth_header, make_user
from tests.test_meh3296_order_notifications import Wire
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture


def _at(hour, minute=0, days=2) -> datetime:
    return as_utc(
        datetime.combine(
            israel_today() + timedelta(days=days), time(hour, minute), tzinfo=ISRAEL_TZ
        )
    )


def _order(db, shop, status="confirmed", **over) -> ProductOrder:
    fields = {"slot_start": _at(10), "slot_end": _at(11), **over}
    return stored_order(db, shop, status, **fields)


def _late(client, order, starts, headers):
    return client.post(
        f"/producers/me/product-orders/{order.id}/late",
        json={"starts": starts},
        headers=headers,
    )


def _fresh(db, order) -> ProductOrder:
    db.expire_all()
    return db.get(ProductOrder, order.id)


def _notices(db, order):
    return (
        db.query(ProductOrderNotification)
        .filter(
            ProductOrderNotification.order_id == order.id,
            ProductOrderNotification.kind == "late_email",
        )
        .all()
    )


def _buyer(db):
    return make_user(db, email="buyer-late@example.com")


def test_a_later_hour_moves_the_hand_over_and_keeps_the_slot(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, user_id=_buyer(db).id)
    res = _late(client, order, "10:30", shop.headers)
    assert res.status_code == 200, res.text
    body = res.json()
    assert datetime.fromisoformat(body["handover_start"]) == _at(10, 30)
    assert datetime.fromisoformat(body["handover_end"]) == _at(11, 30)
    assert datetime.fromisoformat(body["late_from"]["start"]) == _at(10)
    assert datetime.fromisoformat(body["late_from"]["end"]) == _at(11)
    stored = _fresh(db, order)
    assert (as_utc(stored.slot_start), as_utc(stored.slot_end)) == (_at(10), _at(11))
    assert order_window(stored) == (_at(10, 30), _at(11, 30))
    event = db.query(ProductOrderEvent).filter_by(order_id=order.id).one()
    assert event.from_status == event.to_status == "confirmed"
    assert event.note.replace("\u200e", "") == (
        "השעה החדשה: 10:30–11:30, במקום 10:00–11:00"
    )
    assert order_history(db, order.id)[-1]["late"] is True
    assert [n.channel for n in _notices(db, order)] == ["email"]


def test_a_second_delay_keeps_the_first_hour_and_tells_the_buyer_again(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, user_id=_buyer(db).id)
    assert _late(client, order, "10:30", shop.headers).status_code == 200
    [notice] = _notices(db, order)
    notice.outcome, notice.sent_at = "sent", utc_now()
    db.commit()
    res = _late(client, order, "12:00", shop.headers)
    assert datetime.fromisoformat(res.json()["late_from"]["start"]) == _at(10)
    assert datetime.fromisoformat(res.json()["handover_end"]) == _at(13)
    db.expire_all()
    [notice] = _notices(db, order)
    assert notice.outcome == "pending" and notice.sent_at is None


@pytest.mark.parametrize("starts", ["09:30", "10:00", "23:30"])
def test_an_hour_that_is_not_later_today_is_refused(client, db, flag_on, starts):
    shop = Shop(db)
    order = _order(db, shop)
    assert _late(client, order, starts, shop.headers).status_code == 422
    assert _fresh(db, order).late_from_start is None


@pytest.mark.parametrize("observant, code", [(False, 200), (True, 422)])
def test_a_rest_hour_binds_a_business_that_keeps_shabbat(
    client, db, flag_on, monkeypatch, observant, code
):
    from app.services import product_order_handover as handover

    monkeypatch.setattr(handover, "is_rest_time", lambda *_: True)
    shop = Shop(db, shabbat_observant=observant)
    order = _order(db, shop)
    assert _late(client, order, "10:30", shop.headers).status_code == code


def test_an_hour_that_already_passed_is_refused(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, slot_start=_at(0, 0, -1), slot_end=_at(1, 0, -1))
    assert _late(client, order, "02:00", shop.headers).status_code == 422
    assert _fresh(db, order).late_from_start is None


def test_a_window_may_end_at_midnight(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop)
    assert _late(client, order, "23:00", shop.headers).status_code == 200


@pytest.mark.parametrize("status", ["pending", "ready", "handed", "cancelled"])
def test_only_a_confirmed_order_runs_late(client, db, flag_on, status):
    shop = Shop(db)
    over = {"pickup_code": "1234"} if status == "ready" else {}
    order = _order(db, shop, status, **over)
    assert _late(client, order, "10:30", shop.headers).status_code in (404, 409)
    assert _fresh(db, order).late_from_start is None


@pytest.mark.parametrize(
    "over", [{"fulfilment": "shipping"}, {"time_coordinated": True}]
)
def test_an_order_with_no_hour_has_none_to_delay(client, db, flag_on, over):
    shop = Shop(db)
    order = _order(db, shop, **over)
    assert _late(client, order, "10:30", shop.headers).status_code == 409


def test_an_agreed_hour_of_a_day_order_moves_too(client, db, flag_on):
    shop = Shop(db)
    order = _order(
        db,
        shop,
        time_coordinated=True,
        slot_start=_at(8),
        slot_end=_at(20),
        handover_start=_at(12),
        handover_end=_at(13),
    )
    res = _late(client, order, "14:00", shop.headers)
    assert datetime.fromisoformat(res.json()["late_from"]["start"]) == _at(12)
    assert datetime.fromisoformat(res.json()["handover_end"]) == _at(15)


def test_ready_is_still_news_after_the_old_window_ended(db, flag_on):
    shop = Shop(db)
    now = utc_now()
    order = _order(
        db,
        shop,
        "ready",
        pickup_code="1234",
        slot_start=now - timedelta(hours=2),
        slot_end=now - timedelta(hours=1),
        late_from_start=now - timedelta(hours=2),
        handover_start=now - timedelta(minutes=5),
        handover_end=now + timedelta(minutes=55),
    )
    row = ProductOrderNotification(
        order_id=order.id, kind="ready", channel="whatsapp", send_after=now
    )
    assert still_relevant(row, order, now)


def test_no_show_waits_for_the_new_hour(db, flag_on):
    shop = Shop(db)
    now = utc_now()
    order = _order(
        db,
        shop,
        slot_start=now - timedelta(hours=2),
        slot_end=now - timedelta(hours=1),
        handover_start=now - timedelta(minutes=5),
        handover_end=now + timedelta(minutes=55),
    )
    with pytest.raises(Exception) as refused:
        actions.business_no_show(db, order.id, Actor("business", shop.owner.id))
    assert refused.value.status_code == 409


def test_staff_can_and_another_business_cannot(client, db, flag_on, mails):  # noqa: F811
    shop, other = Shop(db), Shop(db)
    order = _order(db, shop)
    assert _late(client, order, "10:30", other.headers).status_code == 404
    member = _staff(client, db, shop, mails)
    assert _late(client, order, "10:30", auth_header(member)).status_code == 200


def test_a_guest_is_owed_no_email(client, db, flag_on):
    shop = Shop(db)
    order = _order(db, shop, user_id=None)
    assert _late(client, order, "10:30", shop.headers).status_code == 200
    assert _notices(db, order) == []


def test_the_email_names_both_hours(client, db, flag_on):
    shop = Shop(db)
    buyer = _buyer(db)
    order = _order(db, shop, user_id=buyer.id, idempotency_key="late-key")
    _late(client, order, "10:30", shop.headers)
    stored = _fresh(db, order)
    captured = {}
    original = outbox._mail
    outbox._mail = lambda to, subject, body, *a, **k: captured.update(subject=subject, body=body)
    try:
        write_late(db, stored, stored.producer, buyer, False)
    finally:
        outbox._mail = original
    assert captured["subject"] == f"ההזמנה שלכם מ{stored.producer.name} מתעכבת"
    assert "השעה החדשה: 10:30–11:30, במקום 10:00–11:00." in captured["body"]


@pytest.mark.parametrize(
    "slot, agreed, reached",
    [
        ((-2, -1), (1, 2), True),  # late: the new hour is still ahead
        ((-4, 8), (-3, -2), True),  # a day order: its day is not over
        ((-2, -1), None, False),
        ((1, 2), None, True),
    ],
)
def test_a_block_reaches_every_order_that_is_not_over(
    client, db, flag_on, slot, agreed, reached
):
    from app.services.blocked_customer_orders import _open_orders_query

    shop, buyer = Shop(db), _buyer(db)
    now = as_utc(utc_now())
    start, end = (now + timedelta(hours=h) for h in slot)
    over = {}
    if agreed:
        over = dict(
            zip(
                ("handover_start", "handover_end"),
                (now + timedelta(hours=h) for h in agreed),
                strict=True,
            )
        )
    order = _order(db, shop, user_id=buyer.id, slot_start=start, slot_end=end, **over)
    found = [o.id for o in _open_orders_query(db, buyer)]
    assert found == ([order.id] if reached else [])


def test_once_it_is_on_a_guest_reads_both_hours_by_whatsapp(  # noqa: PLR0913
    client, db, flag_on, monkeypatch, order_messages_on  # noqa: F811
):
    """ORDER_UPDATES_LIVE (MEH-4467)."""
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = _order(db, shop, user_id=None, idempotency_key="late-guest")
    assert _late(client, order, "10:30", shop.headers).status_code == 200
    db.expire_all()
    outbox.dispatch_due(db)
    ((_, template, _),) = wire.wa
    assert template.name == "product_order_updated_v1"
    assert template.update == "השעה החדשה היא 10:30 עד 11:30, במקום 10:00 עד 11:00"
    assert wire.mail == []
