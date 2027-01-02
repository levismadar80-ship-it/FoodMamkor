"""MEH-4821 (Sapir 01/01/2027): whatever happens to an order, and in whatever
order, every place says the same sum.

tests/test_one_order_everywhere.py asks the places along one fixed path. Here the
business and the buyer do a dozen things to one order in a random sequence, the same
on every run, and after each one all the places are asked again. What the sum should
be is worked out here, not read from the code: the products as listed, a sum the
business offered instead, and the delivery, which an order that grows to the free
total stops paying.

The promises that are not about money: tests/test_order_sequences.py.
"""

import random

import pytest

from app.models.catalog import Product
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.utils.clock import ISRAEL_TZ
from tests._test_meh3263_order_route__common import flag_on, sent  # noqa: F401
from tests.conftest import auth_header
from tests.test_one_order_everywhere import ORDERS, _all, _on, everywhere  # noqa: F401

STEPS = 9
WALKS = range(8)
SHOPS = (
    {"qty": 2, "delivery": 30, "free_from": 120},
    {"qty": 2, "delivery": 30, "offer_from": 110, "sale": 2000},
    {"qty": 3, "delivery": 25, "three_for": 7000, "free_from": 150},
    {"qty": 2},
)


class Walk:
    """One order, and the sum it should come to."""

    def __init__(self, at, case, seed):
        self.at, self.dice, self.told = at, random.Random(seed), []
        self.free_from = case.get("offer_from") or case.get("free_from")
        self.rolls = Product(producer_id=at.shop.producer.id, name="לחמנייה")
        self.rolls.price_min = self.rolls.price_max = 12
        at.db.add(self.rolls)
        at.db.commit()
        self.id = at.order().json()["id"]
        self.goods = self._lines()
        self.fee = case.get("delivery", 0) * 100
        self.paid, self.agreed = 0, False

    def row(self):
        return self.at.views(self.id)["the business's list"]

    def _lines(self):
        rows = self.row()["items"]
        return sum(
            r["qty"] * r["unit_price_agorot"] - (r["discount_agorot"] or 0)
            for r in rows
        )

    def _owner(self, path, body, method="POST"):
        answer = self.at.client.request(
            method, f"{ORDERS}{path}", json=body, headers=self.at.shop.headers
        )
        assert answer.status_code < 300, (self.told, answer.text)

    # --- what can happen --------------------------------------------------------

    def confirm(self):
        self._owner(f"/{self.id}/confirm", {})

    def another_sum_and_yes(self):
        self.goods = self.dice.randrange(3000, 15000, 50)
        offer = {"total_agorot": self.goods, "note": "מחיר אחר"}
        self._owner(f"/{self.id}/propose-change", offer)
        yes = self.at.client.post(
            "/product-orders/status/accept-change",
            json={"order_id": self.id},
            headers=auth_header(self.at.buyer),
        )
        assert yes.status_code == 200, yes.text
        self.agreed = True

    def other_quantities(self):
        """Every line counted again, and sometimes one more product."""
        before, rows = self._lines(), self.row()["items"]
        seen = [{"line_id": r["id"], "qty": r["qty"]} for r in rows]
        keep = [{**line, "qty": self.dice.randint(1, 6)} for line in seen]
        body = {"seen": seen, "keep": keep}
        rolls = str(self.rolls.id)
        if self.dice.random() < 0.5 and rolls not in {r["product_id"] for r in rows}:
            body["items"] = [{"product_id": rolls, "qty": 1}]
            self.told.append("and rolls")
        self._owner(f"/{self.id}/lines", body, "PUT")
        after = self._lines()
        self.goods = max(0, self.goods + after - before)
        if after > before and self.free_from and after >= self.free_from * 100:
            self.fee = 0

    def the_rolls_ran_out(self):
        rows = self.row()["items"]
        rolls = str(self.rolls.id)
        if self.paid or self.agreed or rolls not in {r["product_id"] for r in rows}:
            return
        before = self._lines()
        slot = self.at.db.get(ProductOrder, self.id).slot_start
        day = slot.astimezone(ISRAEL_TZ).date().isoformat()
        self._owner("/sold-out", {"product_id": rolls, "day": day})
        self.goods += self._lines() - before
        self.rolls.in_stock = True
        self.at.db.commit()

    def a_deposit(self):
        room = self.goods + self.fee - self.paid
        if room < 500:
            return
        self._owner(f"/{self.id}/payments", {"amount_agorot": 500, "method": "bit"})
        self.paid += 500

    # --- what must hold ---------------------------------------------------------

    def every_place_agrees(self):
        self.at.db.expire_all()
        limiter.reset()
        total = self.goods + self.fee
        for places in (
            self.at.totals(self.id),
            self.at.owner_sums(self.id),
            self.at.chats(self.id),
        ):
            assert places == _all(places, total), self.told
        if self.told:  # an order still waiting for its answer is on no driver's list
            left = self.at.left(self.id)
            assert left == _all(left, max(0, total - self.paid)), self.told
        assert set(self.at.messages()) <= {total}, self.told


@pytest.mark.parametrize("seed", WALKS)
def test_every_place_says_the_same_sum_after_every_step(everywhere, seed):  # noqa: F811
    case = SHOPS[seed % len(SHOPS)]
    walk = Walk(everywhere(case), case, seed)
    walk.every_place_agrees()
    first = walk.dice.choice((walk.confirm, walk.another_sum_and_yes))
    later = (walk.other_quantities, walk.the_rolls_ran_out, walk.a_deposit)
    weights = (5, 2, 2)
    for step in (first, *walk.dice.choices(later, weights, k=STEPS)):
        walk.told.append(step.__name__)
        step()
        walk.every_place_agrees()
