"""MEH-4821 (Sapir 01/01/2027): one order has one sum, in every place that says it.

The checks before this one compared a product and a business. An order is where
the facts meet: the products, a sale, the delivery, what makes it free, the
minimum, what was paid and what is left. An AI app gave the products without the
delivery while the order page and the emails gave both, and nothing compared them.

Here an order is really sent, confirmed, partly paid and cancelled, and after each
step every place of the server is asked. The site's own places answer the same
cases in frontend/__tests__/OneOrderEverywhere.test.jsx.
"""

import json
import re
from datetime import timedelta
from pathlib import Path

import pytest

from app.models.catalog import DeliveryArea, ProducerOffer
from app.models.product_orders import (
    ProductOrder,
    ProductOrderItem,
    ProductOrderNotification,
)
from app.services import mcp_orders, whatsapp
from app.services import product_order_copy as words
from app.services.mcp_directory import ToolInputError
from app.services.owner_tomorrow_email import OWED, TOTAL, build_tomorrow_email
from app.services.product_order_business_text import buyer_cancelled
from app.services.product_order_facts import order_facts
from app.services.product_order_payments import paid_by_order
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from app.utils.money import shekels_text
from tests._test_meh3263_order_route__common import Shop, flag_on, send, sent  # noqa: F401
from tests.conftest import auth_header
from tests.test_meh2109_customer_order_tools import _buyer
from tests.test_meh2109_customer_order_tools import _call as buyer_call
from tests.test_meh2109_customer_order_tools import _connect as buyer_connect
from tests.test_meh2109_customer_order_tools import _ok
from tests.test_meh3296_order_notifications import Wire, outbox
from tests.test_owner_mcp_oauth import _call as owner_call
from tests.test_owner_mcp_oauth import _connect as owner_connect

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "whole_order_cases.json").read_text(
        encoding="utf-8"
    )
)["cases"]
CITY = "חדרה"
DEPOSIT = 1000
ORDERS = "/producers/me/product-orders"


@pytest.fixture(autouse=True)
def _on(flag_on, monkeypatch):  # noqa: F811
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")


def _shop(db, case):
    shop = Shop(db, min_order_agorot=case.get("site_minimum"))
    business, bread = shop.producer, shop.bread
    business.status, business.slug = "approved", "one-order"
    if "price" in case:
        bread.price_min = bread.price_max = case["price"]
    if "sale" in case:
        bread.sale_price_agorot = case["sale"]
        bread.sale_started_at = utc_now() - timedelta(days=1)
        bread.sale_ends_at = utc_now() + timedelta(days=5)
    if "three_for" in case:
        bread.multi_buy_qty, bread.multi_buy_price_agorot = 3, case["three_for"]
    if "delivery" in case:
        business.offers_delivery = True
        business.delivery_fee = case["delivery"]
        business.free_delivery_above = case.get("free_from")
        area = {"producer_id": business.id, "city": CITY}
        db.add(DeliveryArea(**area, free_delivery_above=case.get("city_free_from")))
    if "offer_from" in case:
        offer = {"offer_type": "free_delivery_above", "threshold_unit": "ils"}
        ends = israel_today() + timedelta(days=10)
        db.add(
            ProducerOffer(
                producer_id=business.id,
                threshold_value=case["offer_from"],
                expires_at=ends,
                **offer,
            )
        )
    db.commit()
    return shop


class Everywhere:
    """One business, one buyer, and every place that says what an order comes to."""

    def __init__(self, client, db, sent, monkeypatch, case):  # noqa: F811, PLR0913
        self.client, self.db, self.sent = client, db, sent
        # WhatsApp refuses, so each message also comes as the email behind it.
        self.wire = Wire(monkeypatch, whatsapp.OUTCOME_FAILED, http_status=400)
        self.shop, self.buyer = _shop(db, case), _buyer(db)
        self.how = {"fulfilment": "pickup"}
        if "delivery" in case:
            self.how = {"fulfilment": "delivery", "delivery_city": CITY}
        self.items = [{"product_id": str(self.shop.bread.id), "qty": case["qty"]}]
        self.hers = buyer_connect(client, self.buyer)
        _, tokens = owner_connect(client, self.shop.owner)
        self.owners = tokens["access_token"]

    def quotes(self):
        """The cart on the site, and quote_order of an AI app."""
        cart = {"items": self.items, **self.how}
        return (
            self.client.post(
                "/product-orders/quote", json={"producer_id": self.shop.id, **cart}
            ),
            lambda: mcp_orders.quote_tool(self.db, {"slug": "one-order", **cart}),
        )

    def order(self, **over):
        where = {"delivery_address": "הרצל 1"} if "delivery_city" in self.how else {}
        body = {"items": self.items, **self.how, **where, **over}
        headers = auth_header(self.buyer)
        return send(self.client, self.shop, self.sent, headers=headers, **body)

    def owner_does(self, order_id, step, **body):
        answer = self.client.post(
            f"{ORDERS}/{order_id}/{step}", json=body, headers=self.shop.headers
        )
        assert answer.status_code == 200, answer.text
        return answer.json()

    # --- the places -----------------------------------------------------------

    def _get(self, path, who):
        answer = self.client.get(path, headers=auth_header(who))
        assert answer.status_code == 200, answer.text
        return answer.json()

    def views(self, order_id):
        """The raw amounts the site's own pages add up (toPayAgorot)."""
        page = self.client.post(
            "/product-orders/status",
            json={"order_id": order_id},
            headers=auth_header(self.buyer),
        )
        assert page.status_code == 200, page.text
        mine = self._get("/users/me/product-orders", self.buyer)["orders"]
        list_ = self._get(ORDERS, self.shop.owner)["orders"]
        return {
            "the order page": page.json(),
            "her list of orders": mine[0],
            "the business's list": list_[0],
        }

    def totals(self, order_id):
        """What each place says the order comes to, in agorot."""
        out = {}
        for place, view in self.views(order_id).items():
            goods = view["final_total_agorot"]
            goods = view["estimated_total_agorot"] if goods is None else goods
            out[place] = goods + view["delivery_fee_agorot"]
        for name, row in self.ai_rows(order_id):
            out[name] = row["total_agorot"]
            assert row["total"].split()[0] == shekels_text(row["total_agorot"])
        return out

    def ai_rows(self, order_id):
        """The order as each AI app gets it, alone and in the list."""
        one = {"order_id": order_id}
        for who, call, token, get, many in (
            ("her AI app", buyer_call, self.hers, "get_my_order", "list_my_orders"),
            ("the owner's AI app", owner_call, self.owners, "get_order", "list_orders"),
        ):
            single = _ok(call(self.client, token, get, one))
            listed = _ok(call(self.client, token, many))["orders"][0]
            for name, row in ((who, single), (f"{who}, the list", listed)):
                yield name, row.get("order", row)

    def owner_sums(self, order_id):
        """The owner's sums over orders: with one order, that order's."""
        slot = self.db.get(ProductOrder, order_id).slot_start
        month = slot.astimezone(ISRAEL_TZ).strftime("%Y-%m")
        owner = self.shop.owner
        report = self._get(f"{ORDERS}/month?month={month}", owner)
        file = self._get(f"{ORDERS}/export?period={month}", owner)["orders"][0]
        people = self._get(f"{ORDERS}/customers", owner)["customers"]
        return {
            "the month": report["total_agorot"],
            "the downloaded file": file["total_agorot"],
            "the list of customers": people[0]["total_agorot"],
        }

    def left(self, order_id):
        """What is still to be paid: the driver's list, owner_orders_tomorrow,
        both order views, her AI app and an email that says «לתשלום»."""
        order = self.db.get(ProductOrder, order_id)
        day = order.slot_start.astimezone(ISRAEL_TZ).date().isoformat()
        wanted = {"day": day, "fulfilment": order.fulfilment}
        link = self.client.post(
            "/producers/me/orders/handover-link", json=wanted, headers=self.shop.headers
        )
        assert link.status_code == 200, link.text
        token = link.json()["url"].split("#t=")[1]
        sheet = self.client.post("/product-orders/handover-list", json={"token": token})
        paid = paid_by_order(self.db, [order.id])
        _, mail = build_tomorrow_email("המאפייה", israel_today(), [order], 0, paid)
        out = {
            "the list for the driver": sheet.json()["orders"][0]["collect_agorot"],
            "tomorrow's email": _said(OWED, "owed", mail),
        }
        assert _said(TOTAL, "total", mail) == self.totals(order_id)["the order page"]
        for place, view in self.views(order_id).items():
            out[place] = view["left_to_pay_agorot"]
        hers = _ok(
            buyer_call(self.client, self.hers, "get_my_order", {"order_id": order_id})
        )
        out["her AI app"] = hers["left_to_pay_agorot"]
        assert hers["left_to_pay"].split()[0] == shekels_text(out["her AI app"])
        text = order_facts(order, words=words)
        out["an email to her"] = _said(words.TOTAL_LINE, "total", text)
        confirmed = outbox._buyer_template("confirmed", order, "המאפייה", "link")
        out["the WhatsApp"] = round(float(confirmed.total.replace(",", "")) * 100)
        return out

    def texts(self):
        """Every message due now, sent: the emails and the WhatsApps."""
        self.wire.mail.clear()
        self.wire.wa.clear()
        self.db.query(ProductOrderNotification).filter_by(outcome="pending").update(
            {"send_after": utc_now() - timedelta(minutes=1)}
        )
        self.db.commit()
        while outbox.dispatch_due(self.db):
            pass
        mails = [body for _to, _subject, body, _test in self.wire.mail]
        return mails + [str(template) for _to, template, _ in self.wire.wa]

    def messages(self):
        """Every total the emails due now name."""
        sums = (_said(words.TOTAL_LINE, "total", text) for text in self.texts())
        return [total for total in sums if total is not None]

    def chats(self, order_id):
        """Every WhatsApp of an order that names its total, by kind."""
        order = self.db.get(ProductOrder, order_id)
        out = {}
        for name, kind in outbox.KINDS.items():
            if kind.to_business is not None:
                template = outbox._business_text(name, order, utc_now())[0]
            elif kind.buyer_whatsapp is not None:
                template = outbox._buyer_template(name, order, "המאפייה", "link")
            else:
                continue
            if total := getattr(template, "total", None):
                out[name] = round(float(total.replace(",", "")) * 100)
        return out

    def after_her_account_is_gone(self, order_id):
        """The one sum left to refund by, once her details are erased."""
        order = self.db.get(ProductOrder, order_id)
        kept, order.customer_phone = order.customer_phone, None
        _, _, body = buyer_cancelled(order, None, 0)
        order.customer_phone = kept
        return _said("סה״כ: {total} ₪", "total", body)


def _said(line, key, text):
    """The amount a message puts in `line`, in agorot; None when it has no such line."""
    before, after = line.strip().split("{" + key + "}")
    found = re.search(re.escape(before) + r"([\d,.]+)" + re.escape(after), text)
    return round(float(found[1].replace(",", "")) * 100) if found else None


def _all(places, want):
    return dict.fromkeys(places, want)


@pytest.fixture
def everywhere(client, db, sent, monkeypatch):  # noqa: F811
    return lambda case: Everywhere(client, db, sent, monkeypatch, case)


SENT = [case for case in CASES if "refused" not in case]
REFUSED = [case for case in CASES if "refused" in case]


def _by_name(rows):
    return pytest.mark.parametrize("case", rows, ids=[row["name"] for row in rows])


@_by_name(SENT)
def test_the_sum_in_every_place_from_the_cart_to_the_month(everywhere, case):
    at = everywhere(case)
    goods, fee = case["goods"], case["fee"]
    total = goods + fee

    site, agent = at.quotes()
    quote, told = site.json(), agent()
    assert (quote["subtotal_agorot"], quote["delivery_fee_agorot"]) == (goods, fee)
    assert quote["total_agorot"] == total
    assert [round(told[key] * 100) for key in ("goods_ils", "delivery_fee_ils")] == [
        goods,
        fee,
    ]
    assert round(told["total_ils"] * 100) == total

    made = at.order(expected_total_agorot=total)
    assert made.status_code == 201, made.text
    order_id = made.json()["id"]
    for step in ("pending", "confirmed"):
        if step == "confirmed":
            at.owner_does(order_id, "confirm")
        totals = at.totals(order_id)
        assert totals == _all(totals, total), step
        sums = at.messages()
        assert sums and set(sums) == {total}, step
    chats = at.chats(order_id)
    assert {"new_order", "confirmed"} <= set(chats)
    assert chats == _all(chats, total)
    assert at.after_her_account_is_gone(order_id) == total

    sums = at.owner_sums(order_id)
    assert sums == _all(sums, total)
    assert at.left(order_id) == _all(at.left(order_id), total)

    at.owner_does(order_id, "payments", amount_agorot=DEPOSIT, method="bit")
    left = at.left(order_id)
    assert left == _all(left, total - DEPOSIT)
    totals = at.totals(order_id)
    assert totals == _all(totals, total)  # a deposit does not change the price
    at.texts()
    if case.get("delivery") is None:
        at.owner_does(order_id, "ready")
        assert at.messages() == [total - DEPOSIT]

    at.owner_does(order_id, "payments", amount_agorot=total - DEPOSIT, method="bit")
    for place, view in at.views(order_id).items():
        assert view["left_to_pay_agorot"] == 0, place
    assert "לתשלום" not in order_facts(at.db.get(ProductOrder, order_id))


def test_a_custom_request_has_no_sum_anywhere_until_a_price_is_agreed(everywhere):
    at = everywhere({"qty": 1})
    order_id = at.order().json()["id"]
    at.db.query(ProductOrderItem).filter_by(order_id=order_id).delete()
    at.db.query(ProductOrder).update(
        {"is_custom": True, "guests": 20, "estimated_total_agorot": 0}
    )
    at.db.commit()
    for place, view in at.views(order_id).items():
        assert view["unpriced"] is True, place
    for place, row in at.ai_rows(order_id):
        sums = ("total", "total_agorot", "goods", "left_to_pay")
        assert [row.get(key) for key in sums] == [None] * 4, place
        assert row["is_custom"] is True, place
    at.owner_does(order_id, "propose-change", total_agorot=7000, note="עוגה")
    done = at.client.post(
        "/product-orders/status/accept-change",
        json={"order_id": order_id},
        headers=auth_header(at.buyer),
    )
    assert done.status_code == 200, done.text
    for place, view in at.views(order_id).items():
        assert (view["unpriced"], view["left_to_pay_agorot"]) == (False, 7000), place
    for place, row in at.ai_rows(order_id):
        assert row["total_agorot"] == 7000, place


@_by_name(REFUSED)
def test_an_order_under_the_minimum_is_refused_in_every_place(everywhere, case):
    at = everywhere(case)
    site, agent = at.quotes()
    for answer in (site, at.order()):
        assert answer.status_code == 409
        assert answer.json()["detail"]["code"] == case["refused"]
    with pytest.raises(ToolInputError):
        agent()
    assert at.db.query(ProductOrder).count() == 0


@pytest.mark.parametrize(
    ("where", "first", "then", "fee"),
    [
        ({"free_from": 100}, 3, 4, 0),  # 84 -> 112
        ({"free_from": 200}, 3, 4, 3000),
        ({"free_from": 200, "city_free_from": 100}, 3, 4, 0),
        ({"offer_from": 100}, 3, 4, 0),
        ({"free_from": 100}, 4, 3, 0),  # it shrank: the free delivery stays free
        ({"free_from": 50}, 1, 1, 3000),  # nothing grew
    ],
)
def test_an_order_that_grows_to_free_delivery_stops_paying_for_it(
    everywhere, where, first, then, fee
):
    at = everywhere({"qty": first, "delivery": 30, **where})
    order_id = at.order().json()["id"]
    at.owner_does(order_id, "confirm")
    url = f"{ORDERS}/{order_id}"
    who = at.shop.headers
    shown = at.client.get(f"{url}/free-delivery", headers=who).json()
    line = at.views(order_id)["the business's list"]["items"][0]
    seen = [{"line_id": line["id"], "qty": first}]
    keep = [{"line_id": line["id"], "qty": then}]
    edited = at.client.put(
        f"{url}/lines", json={"seen": seen, "keep": keep}, headers=who
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["delivery_fee_agorot"] == fee
    price = line["unit_price_agorot"]
    totals = at.totals(order_id)
    assert totals == _all(totals, price * then + fee)
    # The form works its total out from this sum, before it is saved.
    free_from = shown["free_above_agorot"]
    if then > first:
        assert (free_from is not None and price * then >= free_from) is (fee == 0)


def test_a_new_price_the_business_offers_is_said_with_the_delivery(everywhere):
    at = everywhere({"qty": 3, "delivery": 30})
    order_id = at.order().json()["id"]
    at.owner_does(order_id, "propose-change", total_agorot=7000, note="בלי אחת")
    views = at.views(order_id)
    offered = {
        place: view["proposal"]["total_agorot"] + view["delivery_fee_agorot"]
        for place, view in views.items()
    }
    one = {"order_id": order_id}
    for who, call, token, get in (
        ("her AI app", buyer_call, at.hers, "get_my_order"),
        ("the owner's AI app", owner_call, at.owners, "get_order"),
    ):
        row = _ok(call(at.client, token, get, one))
        offered[who] = row.get("order", row)["proposal"]["total_agorot"]
    assert offered == _all(offered, 10000)
    accepted = at.client.post(
        "/product-orders/status/accept-change",
        json={"order_id": order_id},
        headers=auth_header(at.buyer),
    )
    assert accepted.status_code == 200, accepted.text
    totals = at.totals(order_id)
    assert totals == _all(totals, 10000)


@pytest.mark.parametrize(("final", "fee"), [(90, 3000), (110, 0)])
def test_a_final_price_typed_in_the_edit_decides_if_delivery_is_free(
    everywhere, final, fee
):
    """The lines grew past the sum, but this is what the products cost."""
    at = everywhere({"qty": 3, "delivery": 30, "free_from": 100})
    order_id = at.order().json()["id"]
    who = at.shop.headers
    at.owner_does(order_id, "confirm")
    at.db.query(ProductOrder).update({"final_total_agorot": 8400})
    at.db.commit()
    line = at.views(order_id)["the business's list"]["items"][0]
    edited = at.client.put(
        f"{ORDERS}/{order_id}/lines",
        json={
            "seen": [{"line_id": line["id"], "qty": 3}],
            "keep": [{"line_id": line["id"], "qty": 4}],
            "final_total_agorot": final * 100,
        },
        headers=who,
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["delivery_fee_agorot"] == fee
