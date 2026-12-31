"""Random sequences on the orders of one business: send, confirm, propose a
change, accept it, run late, edit, cancel, ready, hand over, «לא הגיע» and its
undo, pay, sold out, no answer in time, delete the account. How it plays:
tests/_sequences_common.py. The single moves and their refusals are in
tests/test_meh3218_product_orders.py. Refs MEH-4467.

What was promised, whatever the order of the steps:

1. The log of an order tells its whole story: every move starts where the last
   one ended, is one the table allows, and ends at the order's status.
2. Every move wrote the message it owes to the side that did not make it.
3. A confirmed pickup order has a code, and no two open orders share one.
4. A day never holds more units than the business makes in a day.
5. An order whose payments cover its price is marked paid.
6. The business is counted for the orders it handed, and for no other.
"""

# ruff: noqa: F811 — fixtures are injected by name.

from datetime import timedelta

import pytest
from fastapi import BackgroundTasks
from hypothesis import settings
from hypothesis import strategies as st
from hypothesis.stateful import (
    RuleBasedStateMachine,
    invariant,
    precondition,
    rule,
    run_state_machine_as_test,
)

from app.models.models import User
from app.models.product_orders import (
    PRODUCT_ORDER_CODE_STATUSES,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.models.product_order_payments import ProductOrderPayment
from app.services.product_daily_stock import israel_day
from app.services.product_order_late import LATE_NOTE
from app.services.product_order_payments import to_pay_agorot
from app.services.product_order_state import TRANSITIONS
from app.services.product_order_sweeper import expire_due
from app.services.user_deletion import delete_user_and_data
from app.utils.clock import ISRAEL_TZ, utc_now
from tests._sequences_common import (  # noqa: F401
    RUNS,
    buyers,
    charged,
    example,
    mails,
    reached,
)
from tests._test_meh3263_order_route__common import (  # noqa: F401
    Shop,
    flag_on,
    send,
    sent,
)
from tests.conftest import auth_header

PEOPLE = 3
A_DAY = 4  # units of bread the business makes in a day
PRICE = 2800
BUSINESS = "/producers/me/product-orders"
BUYER = "/product-orders/status"
DAY = st.integers(0, 1)
# Written here and not read from the code: a status dropped there must go red.
HOLDS_ITS_UNITS = ("pending", "change_proposed", "confirmed", "ready", "handed")
# Where a move leads -> the message it owes, by who made it when it matters.
OWED = {
    "confirmed": "confirmed",
    "change_proposed": "change_proposed",
    "ready": "ready",
    "declined": "closed",
    "expired": "closed",
    "handed": "review_request",
}


def owed_by(event):
    """The message `event` owes, or None: undoing a «לא הגיע» owes none."""
    if event.from_status is None:
        return "new_order"
    if event.from_status == event.to_status:
        # No move: a later hour, or an edit, which tells nobody yet (a gap in
        # tests/order_message_register.py). Deleting her account erases the note.
        late = (event.note or "").startswith(LATE_NOTE)
        return "late_email" if late else None
    if event.from_status == "no_show":
        return None
    if event.to_status == "cancelled":
        # The system cancels here only because the buyer deleted her account.
        return "closed" if event.actor == "business" else "buyer_cancelled"
    return OWED.get(event.to_status)


# How the days look when the random steps begin, and what each start gets to by
# itself. Together they reach every move the machine has, so «was this reached»
# is never left to which steps the dice gave: that changed between one computer
# and the next, and a move reached once in thirty sequences was reached in none.
STARTS = {
    "busy": {"ordered", "confirm", "refused"},
    "late and edited": {"late", "lines"},
    "change": {"propose-change"},
    "day fills up": {"propose-change", "ordered"},
    "change accepted, handed, paid": {
        "buyer accept-change",
        "ready",
        "handed",
        "payments",
    },
    "nobody came": {"no-show", "undo-no-show"},
    "sold out": {"sold-out"},
    "the business says no": {"decline", "cancel"},
    "buyers leave": {"buyer cancel", "deleted an account"},
    "no answer": {"expired"},
}


def machine_for(start, client, db, sent, mails):
    class OneShop(RuleBasedStateMachine):
        """One business, three buyers, two days, four breads a day."""

        def __init__(self):
            super().__init__()
            self.step = 0
            self.shop = Shop(db)
            self.shop.bread.daily_limit = A_DAY
            db.commit()
            self.people = [p.id for p in buyers(db, PEOPLE, f"shop{next(example)}")]
            menu = client.get(f"/producers/{self.shop.id}/order-menu").json()
            by_day: dict = {}
            for slot in menu["slots"]:
                if slot["fulfilment"] == "pickup":
                    by_day.setdefault(slot["start"][:10], slot["start"])
            # Not the first day: today's hours run out while the test plays.
            self.slots = [by_day[day] for day in sorted(by_day)[1:3]]
            self._how_the_days_look()
            mails.clear()

        def _how_the_days_look(self):
            """The situation of `start`. Random steps alone reach these too rarely."""
            self._order(0, 2, 0)
            first = self._orders()[0]
            offer = {"note": "אפשר במועד אחר", "slot_start": self.slots[1]}
            match start:
                case "busy":
                    self._business(f"/{first.id}/confirm")
                    self._order(1, 2, 0)
                    self._order(2, 1, 0)  # a fifth bread, on a day of four
                case "late and edited":
                    self._business(f"/{first.id}/confirm")
                    self._late(self._orders()[0], 1)
                    self._edit(self._orders()[0], 1)
                case "change":
                    self._business(f"/{first.id}/propose-change", offer)
                case "day fills up":
                    # Offered a day with room, and then the day fills up.
                    self._business(f"/{first.id}/propose-change", offer)
                    self._order(1, 3, 1)
                case "change accepted, handed, paid":
                    self._business(f"/{first.id}/propose-change", offer)
                    self._buyer(self._orders()[0], "accept-change")
                    for move in ("ready", "handed"):
                        self._business(f"/{self._orders()[0].id}/{move}")
                    self._pay(self._orders()[0], PRICE)
                case "nobody came":
                    self._business(f"/{first.id}/confirm")
                    self._no_show(self._orders()[0], by_mistake=True)
                case "sold out":
                    self._business(f"/{first.id}/confirm")
                    self._order(1, 1, 0)
                    self._sold_out(0)
                case "the business says no":
                    self._business(f"/{first.id}/decline", {"note": "נגמר הקמח"})
                    self._order(1, 2, 0)
                    second = self._orders("pending")[0].id
                    self._business(f"/{second}/confirm")
                    self._business(f"/{second}/cancel", {"note": "נגמר הקמח"})
                case "buyers leave":
                    self._buyer(first, "cancel")
                    self._order(1, 2, 0)
                    self._delete_account(self.people[1])
                case "no answer":
                    self._expire(first)

        # ---------- helpers ----------

        def _after(self):
            mails.clear()
            db.expire_all()
            self.step += 1

        def _orders(self, *statuses):
            q = db.query(ProductOrder).filter(
                ProductOrder.producer_id == self.shop.producer.id
            )
            if statuses:
                q = q.filter(ProductOrder.status.in_(statuses))
            return q.order_by(ProductOrder.created_at, ProductOrder.id).all()

        def _pick(self, data, *statuses):
            """An order the move fits, or any order: a refusal is a step too."""
            return data.draw(st.sampled_from(self._orders(*statuses) or self._orders()))

        def _business(self, path, body=None, verb="POST"):
            r = client.request(
                verb,
                f"{BUSINESS}{path}",
                json=body or {},
                headers=self.shop.headers,
            )
            assert r.status_code < 500, r.text
            assert r.status_code != 422, r.text  # the test sent a wrong form
            if r.status_code < 300:
                reached[path.split("/")[-1]] += 1
            self._after()
            return r

        def _buyer(self, order, what):
            user = db.get(User, order.user_id) if order.user_id else None
            if user is not None:
                r = client.post(
                    f"{BUYER}/{what}",
                    json={"order_id": str(order.id)},
                    headers=auth_header(user),
                )
                assert r.status_code < 500, r.text
                if r.status_code < 300:
                    reached[f"buyer {what}"] += 1
            self._after()

        def _delete_account(self, person):
            user = db.get(User, person)
            if user is not None:
                tasks = BackgroundTasks()
                delete_user_and_data(db, user, tasks, context="test")
                reached["deleted an account"] += 1
            self._after()

        def _no_show(self, order, by_mistake):
            order.slot_start = utc_now() - timedelta(hours=3)
            order.slot_end = utc_now() - timedelta(hours=2)
            db.commit()
            key = order.id
            self._business(f"/{key}/no-show")
            if by_mistake:
                self._business(f"/{key}/undo-no-show")

        def _pay(self, order, amount):
            body = {"amount_agorot": amount, "method": "cash"}
            self._business(f"/{order.id}/payments", body)

        def _late(self, order, quarters):
            """A quarter of an hour later, or more, on the same day."""
            starts = order.handover_start or order.slot_start
            if starts < utc_now():
                return  # «לא הגיע» and its undo put it in the past
            later = starts.astimezone(ISRAEL_TZ) + timedelta(minutes=15 * quarters)
            self._business(f"/{order.id}/late", {"starts": f"{later:%H:%M}"})

        def _edit(self, order, qty):
            seen = [{"line_id": str(i.id), "qty": i.qty} for i in order.items]
            keep = [{**line, "qty": qty} for line in seen]
            body = {"seen": seen, "keep": keep}
            self._business(f"/{order.id}/lines", body, verb="PUT")

        def _sold_out(self, day):
            body = {"product_id": str(self.shop.bread.id), "day": self.slots[day][:10]}
            self._business("/sold-out", body)

        def _expire(self, order):
            order.expires_at = utc_now() - timedelta(minutes=1)
            db.commit()
            reached["expired"] += expire_due(db)
            self._after()

        def _log(self, order):
            return (
                db.query(ProductOrderEvent)
                .filter(ProductOrderEvent.order_id == order.id)
                .order_by(ProductOrderEvent.created_at, ProductOrderEvent.id)
                .all()
            )

        # ---------- what buyers do ----------

        @rule(who=st.integers(0, PEOPLE - 1), qty=st.integers(1, 3), day=DAY)
        def order(self, who, qty, day):
            self._order(who, qty, day)

        def _order(self, who, qty, day):
            user = db.get(User, self.people[who])
            if user is not None:
                items = [{"product_id": str(self.shop.bread.id), "qty": qty}]
                r = send(
                    client,
                    self.shop,
                    sent,
                    headers=auth_header(user),
                    items=items,
                    slot_start=self.slots[day],
                    phone=f"05{next(example) + 20_000_000}",
                )
                assert r.status_code < 500, r.text
                assert r.status_code != 422, r.text
                reached["ordered" if r.status_code < 300 else "refused"] += 1
            self._after()

        @precondition(lambda self: self._orders())
        @rule(data=st.data())
        def buyer_cancels(self, data):
            self._buyer(self._pick(data, "pending", "confirmed"), "cancel")

        @precondition(lambda self: self._orders("change_proposed"))
        @rule(data=st.data())
        def buyer_accepts(self, data):
            self._buyer(self._pick(data, "change_proposed"), "accept-change")

        @precondition(lambda self: self.step > 5 and self._orders())
        @rule(data=st.data())
        def buyer_deletes_her_account(self, data):
            self._delete_account(data.draw(st.sampled_from(self.people)))

        # ---------- what the business does ----------

        @precondition(lambda self: self._orders("pending"))
        @rule(data=st.data())
        def confirm(self, data):
            self._business(f"/{self._pick(data, 'pending').id}/confirm")

        @precondition(lambda self: self._orders("pending"))
        @rule(data=st.data(), day=st.sampled_from([0, 1, None]))
        def propose_a_change(self, data, day):
            """Another day, or another price."""
            order = self._pick(data, "pending")
            body = {"note": "אפשר במועד אחר"}
            if day is None:
                body["total_agorot"] = PRICE
            else:
                body["slot_start"] = self.slots[day]
            self._business(f"/{order.id}/propose-change", body)

        @precondition(lambda self: self._orders())
        @rule(data=st.data(), move=st.sampled_from(["ready", "cancel", "decline"]))
        def move(self, data, move):
            order = self._pick(data, "pending" if move == "decline" else "confirmed")
            self._business(f"/{order.id}/{move}", {"note": "נגמר הקמח"})

        @precondition(lambda self: self._orders("confirmed"))
        @rule(data=st.data(), quarters=st.integers(1, 4))
        def runs_late(self, data, quarters):
            self._late(self._pick(data, "confirmed"), quarters)

        @precondition(lambda self: self._orders("confirmed", "ready"))
        @rule(data=st.data(), qty=st.integers(1, 3))
        def edits_an_order(self, data, qty):
            self._edit(self._pick(data, "confirmed", "ready"), qty)

        @precondition(lambda self: self._orders("confirmed", "ready"))
        @rule(data=st.data())
        def hand_over(self, data):
            self._business(f"/{self._pick(data, 'confirmed', 'ready').id}/handed")

        @precondition(lambda self: self._orders("confirmed", "ready"))
        @rule(data=st.data(), by_mistake=st.booleans())
        def nobody_came(self, data, by_mistake):
            """Her time passes, and the business marks «לא הגיע»."""
            self._no_show(self._pick(data, "confirmed", "ready"), by_mistake)

        @precondition(lambda self: self._orders("confirmed", "ready", "handed"))
        @rule(data=st.data(), amount=st.sampled_from([PRICE, 3 * PRICE]))
        def log_a_payment(self, data, amount):
            self._pay(self._pick(data, "confirmed", "ready", "handed"), amount)

        @precondition(lambda self: self.step > 4 and self._orders("confirmed"))
        @rule(day=DAY)
        def sold_out(self, day):
            self._sold_out(day)

        # ---------- time passes ----------

        @precondition(lambda self: self._orders("pending", "change_proposed"))
        @rule(data=st.data())
        def nobody_answers(self, data):
            self._expire(self._pick(data, "pending", "change_proposed"))

        # ---------- what must hold after every step ----------

        @invariant()
        def every_log_tells_the_whole_story(self):
            for order in self._orders():
                at = None
                for event in self._log(order):
                    assert event.from_status == at, (
                        f"a move from {event.from_status} while it was {at}"
                    )
                    if at not in (None, "no_show", event.to_status):
                        assert event.to_status in TRANSITIONS[at]
                    at = event.to_status
                assert order.status == at, f"{order.status}, but the log says {at}"

        @invariant()
        def every_move_wrote_its_message(self):
            rows = db.query(
                ProductOrderNotification.order_id, ProductOrderNotification.kind
            )
            written = set(rows)
            for order in self._orders():
                for event in self._log(order):
                    kind = owed_by(event)
                    assert kind is None or (order.id, kind) in written, (
                        f"{event.from_status} to {event.to_status} by "
                        f"{event.actor}: no \"{kind}\" message"
                    )

        @invariant()
        def no_two_open_orders_share_a_code(self):
            codes = [o.pickup_code for o in self._orders(*PRODUCT_ORDER_CODE_STATUSES)]
            assert None not in codes, "a confirmed order with no code"
            assert len(codes) == len(set(codes)), codes

        @invariant()
        def no_day_holds_more_than_it_makes(self):
            units: dict = {}
            for order in self._orders(*HOLDS_ITS_UNITS):
                if order.slot_start > utc_now():
                    day = israel_day(order.slot_start)
                    units[day] = units.get(day, 0) + sum(i.qty for i in order.items)
            assert all(n <= A_DAY for n in units.values()), units

        @invariant()
        def whoever_paid_in_full_is_marked_paid(self):
            paid: dict = {}
            for row in db.query(ProductOrderPayment):
                paid[row.order_id] = paid.get(row.order_id, 0) + row.amount_agorot
            for order in self._orders():
                if order.id in paid:
                    full = paid[order.id] >= to_pay_agorot(order)
                    assert (order.paid_at is not None) == full, (
                        f"paid {paid[order.id]} of {to_pay_agorot(order)}"
                    )

        @invariant()
        def the_business_is_counted_for_what_it_handed(self):
            counted = charged(db, "product_order")
            for order in self._orders():
                assert (order.id in counted) == (order.status == "handed"), order.status

    return OneShop


# One start is one test, so no test nears the minute CI gives it. The moves of
# `start` must have been accepted: without this a run in which every request was
# refused would keep every promise and prove nothing.
@pytest.mark.parametrize("start", STARTS)
def test_any_sequence_keeps_every_promise(start, client, db, flag_on, sent, mails):
    reached.clear()
    machine = machine_for(start, client, db, sent, mails)
    run_state_machine_as_test(machine, settings=settings(RUNS, max_examples=8))
    missing = STARTS[start] - set(reached)
    assert not missing, f"no sequence reached: {sorted(missing)}"
