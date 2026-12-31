"""Random sequences on one rescue bag: reserve, cancel, hand over, «לא הגיע»,
delete the account, change the allergens, cancel the whole bag, let the time
pass. How it plays: tests/_sequences_common.py. Refs MEH-4467.

What was promised, whatever the order of the steps:

1. Every bag is counted once: still for sale, reserved, handed or not
   collected. None is lost and none appears.
2. A buyer never holds more than two bags of one offer.
3. A bag that was handed, cancelled or not collected stays that way.
4. Whoever reserved, and whoever lost her reservation, hears it.
5. A change to the allergens reaches everyone who still holds a bag.
6. The business is counted for the bags it handed, and for no other.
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
from app.models.rescue import RESCUE_MAX_QTY_PER_ORDER, RescueOffer, RescueOrder
from app.services.user_deletion import delete_user_and_data
from app.utils.clock import utc_now
from tests._sequences_common import (  # noqa: F401
    RUNS,
    buyers,
    charged,
    example,
    mail_breaks,
    mails,
    reached,
)
from tests.conftest import auth_header
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

PEOPLE = 3
WHO = st.integers(0, PEOPLE - 1)
# Which mail tells a buyer how her reservation stands now.
SAYS = {"rescue_reserved": "reserved", "rescue_cancelled": "cancelled"}


def machine_for(client, db, shop, mails, bags):
    class OneBag(mail_breaks(db, mails), RuleBasedStateMachine):
        """One offer of `bags`, three buyers."""

        def __init__(self):
            super().__init__()
            mails.start(db)
            self.step = 0
            self.owner = shop["owner"]
            self.offer = _seed_offer(db, shop["location"], qty_total=bags)
            tag = f"bag{next(example)}"
            self.people = [(p.id, p.email) for p in buyers(db, PEOPLE, tag)]
            self.last_mail: dict[str, tuple[str, int]] = {}
            self.closed: dict = {}  # order id -> the status it closed in
            self.gone = 0  # bags that left with a deleted account
            self.orders: list = []  # as they stand after the last step
            self.allergens = ["gluten"]
            self._set_allergens()
            mails.clear()

        # ---------- helpers ----------

        def _after(self):
            for to, what in mails:
                reached[what] += 1
                self.last_mail[to] = (what, self.step)
            mails.clear()
            db.expire_all()
            of_this_bag = RescueOrder.offer_id == self.offer.id
            self.orders = (
                db.query(RescueOrder)
                .filter(of_this_bag)
                .order_by(RescueOrder.created_at, RescueOrder.id)
                .all()
            )
            for order in self._orders():
                if order.status != "reserved":
                    self.closed.setdefault(order.id, order.status)
            self.step += 1

        def _orders(self, *statuses):
            return [o for o in self.orders if not statuses or o.status in statuses]

        def _post(self, user, path, body=None):
            kwargs = {"json": body} if body is not None else {}
            r = client.post(f"/rescue{path}", headers=auth_header(user), **kwargs)
            assert r.status_code < 500, r.text
            return r.status_code < 300

        def _set_allergens(self):
            r = client.put(
                "/producers/me/rescue/typical-items",
                json={"items": ["לחם"], "allergens": self.allergens},
                headers=auth_header(self.owner),
            )
            assert r.status_code == 200, r.text

        def _move_times(self, **hours):
            offer = db.get(RescueOffer, self.offer.id)
            for column, ahead in hours.items():
                setattr(offer, column, utc_now() + timedelta(hours=ahead))
            db.commit()

        # ---------- what buyers do ----------

        @rule(who=WHO, qty=st.integers(1, 2))
        def reserve(self, who, qty):
            user = db.get(User, self.people[who][0])
            if user is not None:
                body = {"offer_id": str(self.offer.id), "qty": qty}
                self._post(user, "/orders", body)
            self._after()

        @precondition(lambda self: self._orders())
        @rule(data=st.data())
        def cancel(self, data):
            self._cancel(data.draw(st.sampled_from(self._orders())))

        def _cancel(self, order):
            self._post(order.user, f"/orders/{order.id}/cancel")
            self._after()

        @precondition(lambda self: self._orders())
        @rule(data=st.data())
        def delete_account(self, data):
            self._delete_account(data.draw(st.sampled_from(self._orders())))

        def _delete_account(self, order):
            self.gone += sum(
                o.qty
                for o in self._orders("handed", "no_show")
                if o.user_id == order.user_id
            )
            tasks = BackgroundTasks()
            delete_user_and_data(db, order.user, tasks, context="test")
            for task in tasks.tasks:
                task.func(*task.args, **task.kwargs)
            reached["deleted an account"] += 1
            self._after()

        # ---------- what the business does ----------

        @precondition(lambda self: self._orders())
        @rule(data=st.data(), mark=st.sampled_from(["handed", "no-show"]))
        def mark(self, data, mark):
            self._mark(
                data.draw(st.sampled_from(self._orders("reserved") or self._orders())),
                mark,
            )

        def _mark(self, order, mark):
            if mark == "no-show" and self.offer.pickup_end > utc_now():
                # Known only once the pickup is over.
                self._move_times(cancel_until=-3, pickup_start=-2, pickup_end=-1)
            if self._post(self.owner, f"/orders/{order.id}/{mark}"):
                reached[mark] += 1
            self._after()

        @precondition(lambda self: self._orders("reserved"))
        @rule()
        def change_the_allergens(self):
            holding = {o.user.email for o in self._orders("reserved")}
            over = self.offer.pickup_end <= utc_now()
            self.allergens = ["milk"] if self.allergens == ["gluten"] else ["gluten"]
            self._set_allergens()
            told = {to for to, what in mails if what == "pickup_updated"}
            assert mails.down or over or holding <= told, (
                f"never heard: {holding - told}"
            )
            self._after()

        @precondition(lambda self: self.step > 5)
        @rule()
        def cancel_the_bag(self):
            self._post(self.owner, f"/offers/{self.offer.id}/cancel")
            self._after()

        # ---------- time passes ----------

        @precondition(lambda self: self._orders("reserved"))
        @rule(pickup_ended=st.booleans())
        def time_passes(self, pickup_ended):
            if pickup_ended:
                self._move_times(cancel_until=-3, pickup_start=-2, pickup_end=-1)
            else:
                self._move_times(cancel_until=-1)
            self._after()

        # ---------- what must hold after every step ----------

        @invariant()
        def every_bag_is_counted_once(self):
            offer = db.get(RescueOffer, self.offer.id)
            if offer.status != "active":
                return
            held = sum(o.qty for o in self._orders("reserved", "handed", "no_show"))
            assert offer.qty_left + held + self.gone == offer.qty_total, (
                f"{offer.qty_left} for sale, {held} held, "
                f"{self.gone} with deleted accounts, of {offer.qty_total}"
            )

        @invariant()
        def a_cancelled_bag_holds_no_reservation(self):
            if db.get(RescueOffer, self.offer.id).status == "cancelled":
                assert not self._orders("reserved")

        @invariant()
        def nobody_holds_more_than_two(self):
            holds: dict = {}
            for o in self._orders("reserved", "handed"):
                holds[o.user_id] = holds.get(o.user_id, 0) + o.qty
            assert all(n <= RESCUE_MAX_QTY_PER_ORDER for n in holds.values()), holds

        @invariant()
        def a_closed_order_stays_closed(self):
            for order in self._orders():
                was = self.closed.get(order.id, order.status)
                assert order.status == was, f"{was} became {order.status}"

        @invariant()
        def every_buyer_heard_how_her_reservation_stands(self):
            if mails.down:
                return
            holds: dict = {}
            for order in self._orders():
                holds.setdefault(order.user.email, set()).add(order.status)
            for email, statuses in holds.items():
                what, _ = self.last_mail.get(email, (None, None))
                # An email that waited is dropped once it is no longer true: she
                # has the bag in her hands, or the pickup is over.
                over = db.get(RescueOffer, self.offer.id).pickup_end <= utc_now()
                moot = {"handed", "reserved"} if over else {"handed"}
                if what is None and statuses <= moot:
                    continue
                assert what is not None, f"{email} heard nothing"
                if statuses == {"cancelled"} and what in SAYS:
                    assert SAYS[what] == "cancelled", (
                        f"{email} still thinks she has one"
                    )

        @invariant()
        def the_business_is_counted_for_what_it_handed(self):
            counted = charged(db, "rescue_bag")
            for order in self._orders():
                assert (order.id in counted) == (order.status == "handed"), order.status

    return OneBag


# What the steps must be able to do. Without this a run in which every request was
# refused would keep every promise and prove nothing.
MUST_REACH = {
    "rescue_reserved",
    "rescue_cancelled",
    "pickup_updated",
    "handed",
    "no-show",
    "deleted an account",
    "sent late",
}


def test_every_step_of_the_sequences_works(client, db, rescue_on, shop, mails):
    """One fixed walk through every step. The random sequences below were asked for
    the same list, and 20 of them now and then hold no «no-show» (30/12/2026)."""
    reached.clear()
    walk = machine_for(client, db, shop, mails, 4)()

    def then(step, *args, **kwargs):
        step(*args, **kwargs)
        for promise in walk.invariants:
            promise.function(walk)

    for who in range(PEOPLE):
        then(walk.reserve, who=who, qty=1)
    then(walk.change_the_allergens)
    first, second, third = walk._orders("reserved")
    then(walk.the_mail_goes_down)
    then(walk._cancel, first)
    then(walk.the_mail_comes_back)
    then(walk._mark, second, "handed")
    then(walk._mark, third, "no-show")
    then(walk._delete_account, second)
    missing = MUST_REACH - set(reached)
    assert not missing, f"never reached: {sorted(missing)}"


# Three short tests and not one long one: 60 sequences took 50 seconds here and 72
# on a busy runner, past pytest's 60 (30/12/2026). Two bags are all one buyer may
# take, four are enough for everyone to hold some.
@pytest.mark.parametrize("bags", [2, 3, 4])
def test_any_sequence_keeps_every_promise(client, db, rescue_on, shop, mails, bags):
    reached.clear()
    machine = machine_for(client, db, shop, mails, bags)
    run_state_machine_as_test(machine, settings=settings(RUNS, max_examples=20))
    assert reached["rescue_reserved"], "no sequence reserved a bag"
