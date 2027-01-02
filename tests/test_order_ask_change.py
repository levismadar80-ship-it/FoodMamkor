"""«לבקש יום או כתובת אחרים» (MEH-4467): POST /product-orders/status/change-options
and …/ask-change for the buyer, POST …/{id}/change-request/answer for the business.

Cells: until the answer the order is as it was; «yes» moves the time, the
address or both, writes the history and owes the reminders anew; «no» changes
nothing; asked twice, each side is told twice; the cap; what cannot be asked
(another status, an owner-added order, a time not on offer, nothing at all, an
address for a pickup); a time that sold out or passed since; an answer to an
older request; an order that moved on while the request waited; the address is
never shown back to whoever holds the link; staff can, another business cannot.
Switched off (MOVE_REQUESTS_LIVE, as it is today): nothing is offered, the two
buyer routes refuse, nothing is owed, and a message already waiting is dropped.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from app.models.models import DeliveryArea
from app.models.order_destinations import ProductOrderDestinationDelivery
from app.models.product_orders import (
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.models.utc_datetime import as_utc
from app.services import order_destination_outbox as lane
from app.services import product_order_moved as moved
from app.services import product_order_outbox as outbox
from app.services.product_order_history import order_history
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._test_meh3263_order_route__common import (  # noqa: F401 — fixtures
    Shop,
    flag_on,
    send,
    sent,
    stored_order,
)
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from tests.conftest import auth_header, make_user
from tests.test_meh3296_order_notifications import Wire, due_order, outcome_of, owe_now
from tests.test_meh4424_order_destinations import add_destination
from tests.test_meh4424_order_destinations import owe_now as owe_copy_now
from tests.test_producer_staff import _staff, mails  # noqa: F401 — fixture

MANAGE = "/producers/me/product-orders"
STREET = "הרצל 1, דירה 4"
NEW_STREET = "ביאליק 9, קומה 2"


@pytest.fixture(autouse=True)
def _on(order_messages_on):  # noqa: F811
    """The request as it will be once Sapir turns it on; «switched off» below."""


class Bought:
    """A confirmed order a buyer really sent, and the calls of both sides."""

    def __init__(self, client, db, sent, shop=None, **over):  # noqa: F811
        self.client, self.db = client, db
        self.shop = shop or Shop(db)
        res = send(client, self.shop, sent, **over)
        assert res.status_code in (200, 201), res.text
        self.id, self.token = res.json()["id"], res.json()["status_token"]
        self.move("confirm")

    def move(self, action, **body):
        url = f"{MANAGE}/{self.id}/{action}"
        res = self.client.post(url, json=body, headers=self.shop.headers)
        assert res.status_code == 200, res.text
        return res.json()

    def options(self):
        url = "/product-orders/status/change-options"
        return self.client.post(url, json={"token": self.token})

    def ask(self, **body):
        url = "/product-orders/status/ask-change"
        return self.client.post(url, json={"token": self.token, **body})

    def answer(self, accept, asked_at=None, headers=None):
        asked_at = asked_at or self.stored().change_asked_at
        return self.client.post(
            f"{MANAGE}/{self.id}/change-request/answer",
            json={"accept": accept, "asked_at": as_utc(asked_at).isoformat()},
            headers=headers or self.shop.headers,
        )

    def later(self, days=2):
        """A time on offer, days from now."""
        after = utc_now() + timedelta(days=days)
        slots = self.options().json()["slots"]
        return next(s for s in slots if datetime.fromisoformat(s["start"]) > after)

    def stored(self) -> ProductOrder:
        self.db.expire_all()
        return self.db.query(ProductOrder).filter_by(id=self.id).one()

    def owed(self, kind):
        self.db.expire_all()
        rows = self.db.query(ProductOrderNotification).filter_by(kind=kind)
        return rows.filter_by(order_id=self.id).all()


@pytest.fixture
def bought(client, db, flag_on, sent):  # noqa: F811
    return Bought(client, db, sent)


def _delivery(client, db, sent, **over):  # noqa: F811
    shop = Shop(db)
    shop.producer.offers_delivery = True
    shop.producer.delivery_fee = 30
    db.add(DeliveryArea(producer_id=shop.producer.id, city="חיפה"))
    db.commit()
    return Bought(
        client,
        db,
        sent,
        shop,
        fulfilment="delivery",
        delivery_city="חיפה",
        delivery_address=STREET,
        **over,
    )


def _start(row) -> datetime:
    return as_utc(row.slot_start)


# --- asking -------------------------------------------------------------------


def test_until_the_business_answers_the_order_stays_as_it_is(bought):
    before = _start(bought.stored())
    slot = bought.later()
    res = bought.ask(slot_start=slot["start"])
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "confirmed" and body["can_ask_change"] is False
    assert datetime.fromisoformat(body["slot_start"]) == before
    assert body["change_request"]["status"] == "waiting"
    assert body["change_request"]["slot_start"] == slot["start"]
    assert _start(bought.stored()) == before
    assert {n.channel for n in bought.owed("change_asked")} == {"whatsapp", "email"}


def test_the_time_the_order_has_is_not_offered_again(bought):
    starts = [
        datetime.fromisoformat(s["start"]) for s in bought.options().json()["slots"]
    ]
    assert starts and _start(bought.stored()) not in starts
    assert len(starts) == len(set(starts))


def test_a_business_with_no_other_time_offers_none(bought):
    from app.models.product_orders import ProducerOrderWindow

    bought.db.query(ProducerOrderWindow).delete()
    bought.db.commit()
    res = bought.options()
    assert res.status_code == 200
    assert res.json() == {"slots": [], "address": False}


@pytest.mark.parametrize("body", [{}, {"delivery_address": NEW_STREET}])
def test_a_pickup_with_no_new_time_asks_for_nothing(bought, body):
    res = bought.ask(**body)
    assert res.status_code == 422
    assert res.json()["detail"]["code"] == "order_ask_nothing"
    assert bought.stored().change_asked_at is None


def test_a_time_that_is_not_on_offer_is_refused(bought):
    odd = utc_now() + timedelta(days=2, minutes=7)
    assert bought.ask(slot_start=odd.isoformat()).status_code == 409
    assert bought.stored().change_asked_at is None


def test_one_request_at_a_time_and_three_in_all(bought):
    slot = bought.later()["start"]
    for _ in range(moved.MAX_ASKS):
        assert bought.ask(slot_start=slot).status_code == 200
        assert bought.ask(slot_start=slot).status_code == 409
        assert bought.answer(False).status_code == 200
    res = bought.ask(slot_start=slot)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_ask_not_possible"
    assert bought.options().status_code == 409


@pytest.mark.parametrize(
    "over",
    [
        {"status": "pending"},
        {"status": "ready", "pickup_code": "1234"},
        {"status": "cancelled"},
        {"source": "owner"},
        {"is_custom": True, "guests": 10},
        {"slot_start": datetime(2026, 1, 5, 8, tzinfo=UTC)},
    ],
    ids=["pending", "ready", "cancelled", "owner", "custom", "started"],
)
def test_what_cannot_be_asked_about(client, db, flag_on, over):  # noqa: F811
    buyer = make_user(db, email="ask-buyer@example.com")
    order = stored_order(
        db, Shop(db), **{"status": "confirmed", **over, "user_id": buyer.id}
    )
    ref = {"order_id": str(order.id)}
    options = client.post(
        "/product-orders/status/change-options", json=ref, headers=auth_header(buyer)
    )
    assert options.status_code == 409, options.text


# --- the answer ---------------------------------------------------------------


def test_yes_moves_the_time_and_says_so_in_the_history(bought):
    slot = bought.later()
    bought.ask(slot_start=slot["start"])
    res = bought.answer(True)
    assert res.status_code == 200, res.text
    assert res.json()["change_request"] is None
    order = bought.stored()
    assert _start(order) == datetime.fromisoformat(slot["start"])
    assert as_utc(order.slot_end) == datetime.fromisoformat(slot["end"])
    assert str(order.status) == "confirmed" and order.change_asked_at is None
    row = order_history(bought.db, order.id)[-1]
    # The title says whose wish it was; the note says only what changed.
    assert row["moved"] is True and row["edit_note"].startswith("המועד החדש")
    view = bought.client.post("/product-orders/status", json={"token": bought.token})
    assert view.json()["change_request"]["status"] == "accepted"
    assert {n.outcome for n in bought.owed("change_answered")} == {"pending"}


def test_no_leaves_everything_and_she_may_ask_again(bought):
    before = _start(bought.stored())
    bought.ask(slot_start=bought.later()["start"])
    assert bought.answer(False).status_code == 200
    order = bought.stored()
    assert _start(order) == before and order.asked_slot_start is None
    view = bought.client.post(
        "/product-orders/status", json={"token": bought.token}
    ).json()
    assert view["change_request"]["status"] == "declined"
    assert view["can_ask_change"] is True
    moves = bought.db.query(ProductOrderEvent).filter_by(order_id=order.id)
    assert not any(e.note and e.note.startswith(moved.MOVED_NOTE) for e in moves)


def test_a_second_request_is_told_again_to_both_sides(bought, monkeypatch):
    wire = Wire(monkeypatch)
    db = bought.db
    bought.shop.producer.phone = "0501234567"
    destination = add_destination(db, bought.shop)
    db.add(
        ProductOrderDestinationDelivery(
            order_id=bought.id,
            destination_id=destination.id,
            kind="new_order",
            outcome="sent",
            send_after=utc_now(),
            sent_at=utc_now(),
        )
    )
    db.commit()
    slot = bought.later()["start"]
    asked, answered, copies = [], [], []
    for _ in range(2):
        assert bought.ask(slot_start=slot).status_code == 200
        outbox.dispatch_due(db)
        asked += [n.id for n in bought.owed("change_asked")]
        [copy] = db.query(ProductOrderDestinationDelivery).filter_by(
            kind="change_asked"
        )
        copies.append(copy.id)
        copy.outcome = "sent"
        db.commit()
        assert bought.answer(False).status_code == 200
        outbox.dispatch_due(db)
        answered += [n.id for n in bought.owed("change_answered")]
    # A new id each time: the mail service drops a second email of one id.
    assert len(set(asked)) == 4
    assert len(set(copies)) == 2
    assert len(set(answered)) == len(answered) == 2
    names = [template.name for _, template, _ in wire.wa]
    assert names.count("product_order_change_request_v1") == 2


def test_yes_owes_the_reminders_of_the_new_time(bought):
    first = bought.later()
    # Get the order on a time far enough for a day-before reminder.
    bought.ask(slot_start=first["start"])
    assert bought.answer(True).status_code == 200
    [reminder] = bought.owed("day_before")
    old_id = reminder.id
    reminder.outcome, reminder.sent_at = "sent", utc_now()
    order = bought.stored()
    order.arrival_confirmed_at = utc_now()
    bought.db.commit()

    second = bought.later(days=3)
    bought.ask(slot_start=second["start"])
    assert bought.answer(True).status_code == 200
    [reminder] = bought.owed("day_before")
    assert reminder.id != old_id and reminder.outcome == "pending"
    due = datetime.fromisoformat(second["start"]) - outbox.DAY_BEFORE
    assert as_utc(reminder.send_after) == due
    assert bought.stored().arrival_confirmed_at is None


def test_her_own_units_do_not_fill_the_day_and_another_buyers_do(bought, sent):  # noqa: F811
    first = bought.later()
    bought.ask(slot_start=first["start"])
    assert bought.answer(True).status_code == 200
    qty = sum(int(line.qty) for line in bought.stored().items)
    bought.shop.bread.daily_limit = qty
    bought.db.commit()
    # Another hour of the day that her own order fills.
    day = datetime.fromisoformat(first["start"]).astimezone(ISRAEL_TZ).date()
    other = next(
        s["start"]
        for s in bought.options().json()["slots"]
        if s["start"] != first["start"]
        and datetime.fromisoformat(s["start"]).astimezone(ISRAEL_TZ).date() == day
    )
    assert bought.ask(slot_start=other).status_code == 200
    assert bought.answer(True).status_code == 200

    free = bought.later(days=4)["start"]
    assert bought.ask(slot_start=free).status_code == 200
    res = send(bought.client, bought.shop, sent, slot_start=free, phone="0529876543")
    assert res.status_code in (200, 201), res.text
    assert bought.answer(True).status_code == 409


def test_the_open_board_is_told_what_waits_for_an_answer(bought):
    def waiting():
        res = bought.client.get(
            MANAGE, params={"to_answer": "true"}, headers=bought.shop.headers
        )
        return [o["id"] for o in res.json()["orders"]]

    assert waiting() == []
    bought.ask(slot_start=bought.later()["start"])
    assert waiting() == [str(bought.id)]
    bought.answer(False)
    assert waiting() == []


def test_a_day_that_sold_out_since_is_refused_and_nothing_changes(bought):
    before = _start(bought.stored())
    slot = bought.later()
    bought.ask(slot_start=slot["start"])
    bought.shop.bread.daily_limit = 1
    bought.db.commit()
    assert bought.answer(True).status_code == 409
    order = bought.stored()
    assert _start(order) == before and order.change_asked_at is not None


def test_a_time_that_passed_since_is_refused(bought):
    bought.ask(slot_start=bought.later()["start"])
    order = bought.stored()
    order.asked_slot_start = utc_now() - timedelta(hours=2)
    order.asked_slot_end = utc_now() - timedelta(hours=1)
    bought.db.commit()
    res = bought.answer(True)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_request_passed"
    assert bought.answer(False).status_code == 200


def test_an_old_card_cannot_answer_a_newer_request(bought):
    slot = bought.later()["start"]
    bought.ask(slot_start=slot)
    old = bought.stored().change_asked_at
    bought.answer(False)
    assert bought.answer(True, asked_at=old).status_code == 409
    bought.ask(slot_start=slot)
    res = bought.answer(True, asked_at=old)
    assert res.status_code == 409
    assert res.json()["detail"]["code"] == "order_request_gone"
    assert bought.stored().change_asked_at is not None


@pytest.mark.parametrize("action", ["ready", "cancel"])
def test_an_order_that_moved_on_forgets_the_request(bought, action):
    bought.ask(slot_start=bought.later()["start"])
    asked = bought.stored().change_asked_at
    assert bought.move(action)["change_request"] is None
    view = bought.client.post(
        "/product-orders/status", json={"token": bought.token}
    ).json()
    # «מוכנה» over an open request is an answer too: it stayed as it was.
    if action == "ready":
        assert view["change_request"]["status"] == "declined"
    else:
        assert view["change_request"] is None
    order = bought.stored()
    assert order.change_asked_at is None and order.asked_slot_start is None
    assert bought.answer(True, asked_at=asked).status_code == 409


def test_a_day_order_keeps_its_agreed_hour_on_the_new_day(db):
    start = as_utc(utc_now() + timedelta(days=1)).replace(minute=0, microsecond=0)
    order = ProductOrder(
        time_coordinated=True,
        slot_start=start - timedelta(hours=3),
        slot_end=start + timedelta(hours=6),
        handover_start=start + timedelta(minutes=30),
        handover_end=start + timedelta(minutes=90),
        # Late by half an hour on the old day only.
        late_from_start=start,
    )
    day = timedelta(days=1)
    window = moved.window_on(order, order.slot_start + day, order.slot_end + day)
    assert window[1] - window[0] == timedelta(hours=1)
    assert (
        window[0].astimezone(moved.ISRAEL_TZ).time()
        == start.astimezone(moved.ISRAEL_TZ).time()
    )


# --- the address --------------------------------------------------------------


def test_a_new_address_is_the_business_s_to_read_and_nobody_else_s(
    client,
    db,
    flag_on,  # noqa: F811
    sent,  # noqa: F811
    monkeypatch,  # noqa: F811
):
    wire = Wire(monkeypatch)
    bought = _delivery(client, db, sent)
    assert bought.options().json()["address"] is True
    res = bought.ask(delivery_address=NEW_STREET)
    assert res.status_code == 200, res.text
    assert res.json()["change_request"]["address"] is True
    assert NEW_STREET not in res.text
    outbox.dispatch_due(db)
    assert wire.wa and not any(NEW_STREET in repr(t) for _, t, _ in wire.wa)
    [card] = client.get(MANAGE, headers=bought.shop.headers).json()["orders"]
    assert card["change_request"]["address"] == NEW_STREET
    assert bought.stored().delivery_address == STREET
    assert bought.answer(True).status_code == 200
    order = bought.stored()
    assert order.delivery_address == NEW_STREET and order.asked_address is None
    notes = [
        e.note or "" for e in db.query(ProductOrderEvent).filter_by(order_id=order.id)
    ]
    assert any("כתובת חדשה" in n for n in notes)
    assert not any(NEW_STREET in n for n in notes)


def test_the_same_address_is_no_change(client, db, flag_on, sent):  # noqa: F811
    assert _delivery(client, db, sent).ask(delivery_address=STREET).status_code == 422


# --- who ----------------------------------------------------------------------


def test_staff_can_answer_and_another_business_cannot(bought, mails):  # noqa: F811
    bought.ask(slot_start=bought.later()["start"])
    other = Shop(bought.db)
    assert bought.answer(True, headers=other.headers).status_code == 404
    member = _staff(bought.client, bought.db, bought.shop, mails)
    assert bought.answer(False, headers=auth_header(member)).status_code == 200


def test_a_stranger_cannot_ask(client, bought):
    ref = {"order_id": str(bought.id), "delivery_address": NEW_STREET}
    assert client.post("/product-orders/status/ask-change", json=ref).status_code in (
        401,
        404,
    )


# --- switched off -------------------------------------------------------------


@pytest.fixture
def off(monkeypatch):
    def turn_off():
        monkeypatch.setattr(moved, "MOVE_REQUESTS_LIVE", False)

    return turn_off


def test_it_ships_switched_off():
    """`_on` patches the name for a test, so the file itself is read."""
    source = Path(moved.__file__).read_text(encoding="utf-8")
    assert "\nMOVE_REQUESTS_LIVE = False\n" in source


def test_switched_off_the_page_offers_nothing_and_both_routes_refuse(bought, off):
    slot = bought.later()["start"]
    off()
    view = bought.client.post("/product-orders/status", json={"token": bought.token})
    assert view.json()["can_ask_change"] is False
    assert view.json()["change_request"] is None
    for res in (bought.options(), bought.ask(slot_start=slot)):
        assert res.status_code == 409
        assert res.json()["detail"]["code"] == "order_ask_not_possible"
    assert bought.stored().change_asked_at is None
    assert bought.owed("change_asked") == []


def test_switched_off_while_one_waits_the_answer_is_saved_and_not_sent(bought, off):
    bought.ask(slot_start=bought.later()["start"])
    off()
    assert bought.answer(False).status_code == 200
    assert bought.owed("change_answered") == []


@pytest.mark.parametrize(
    ("kind", "channel"),
    [
        ("change_asked", "whatsapp"),
        ("change_asked", "email"),
        ("change_answered", "whatsapp"),
        ("answered_email", "email"),
    ],
)
def test_switched_off_nothing_already_waiting_goes_out(
    db, monkeypatch, off, kind, channel
):
    wire = Wire(monkeypatch)
    buyer = make_user(db, email="ask-off@example.com")
    order = due_order(
        db,
        Shop(db),
        "confirmed",
        user_id=buyer.id,
        change_asked_at=utc_now() if kind == "change_asked" else None,
        asked_address=NEW_STREET if kind == "change_asked" else None,
        change_answer=None if kind == "change_asked" else "accepted",
    )
    off()
    row = owe_now(db, order, kind, channel)
    outbox.dispatch_due(db)
    outbox.dispatch_due(db)  # a fallback would be owed by the first pass
    assert outcome_of(db, row)[:2] == ("skipped", outbox.SWITCHED_OFF)
    assert wire.wa == [] and wire.mail == []


def test_switched_off_an_extra_address_is_not_told_either(db, monkeypatch, off):
    wire = Wire(monkeypatch)
    shop = Shop(db)
    order = due_order(db, shop, "confirmed", change_asked_at=utc_now())
    row = owe_copy_now(db, order, add_destination(db, shop))
    row.kind = "change_asked"
    db.commit()
    off()
    lane.dispatch_copies_due(db)
    db.refresh(row)
    assert (row.outcome, row.last_error) == ("skipped", "switched_off")
    assert wire.mail == []
