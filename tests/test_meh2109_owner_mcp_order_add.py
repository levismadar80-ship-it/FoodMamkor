"""refs MEH-2109: record_payment and add_order, the owner's assistant doing
what her order card and «הוספת הזמנה» do.

Discrimination: drop the count check in record_payment's apply → the stale
case goes red; derive a new key per confirm in add_order → «one confirm, one
order» goes red; put the phone in an answer → the privacy case goes red; take
the business's own minimum into account → the minimum case goes red.
"""

import inspect
from datetime import timedelta
from types import SimpleNamespace

import pytest
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import (
    ProductOrder,
    ProductOrderNotification,
    ProducerOrderSettings,
)
from app.routers import chat_owner
from app.schemas.owner_chat import OwnerConfirmRequest
from app.services import mcp_owner_order_add, mcp_owner_payments
from app.services import owner_assistant_tools
from app.utils.clock import ISRAEL_TZ, israel_today
from _test_meh3263_order_route__common import Shop, slot_of, stored_order
from test_meh3970_delivery_needs_fee import _delivers
from test_owner_mcp_oauth import _call
from test_owner_mcp_orders import _error, _ok, _shop_and_token, flag_on  # noqa: F401

PAY, ADD = "record_payment", "add_order"
NAME, PHONE, STREET = "רונית כהן", "052-1234567", "הזית 8"


@pytest.fixture
def s(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)

    class S:
        pass

    S.client, S.db, S.shop = client, db, shop
    S.call = staticmethod(lambda tool, args: _call(client, token, tool, args))

    def confirm(tool, args, preview):
        more = {"confirm": True, "confirm_token": preview["confirm_token"]}
        return _call(client, token, tool, {**args, **more})

    S.confirm = staticmethod(confirm)
    return S


def _pay(order, amount, **more):
    return {
        "order_id": str(order.id),
        "amount_agorot": amount,
        "method": "bit",
        **more,
    }


def _payments(s, order):
    s.db.expire_all()
    rows = s.db.query(ProductOrderPayment).filter_by(order_id=order.id).all()
    return sorted(int(r.amount_agorot) for r in rows)


# ------------------------------------------------------------ record_payment


def test_a_deposit_then_the_balance_marks_it_paid(s):
    order = stored_order(s.db, s.shop, "confirmed")  # 56 shekels
    first = _pay(order, 2000)
    preview = _ok(s.call(PAY, first))
    assert preview["applied"] is False and _payments(s, order) == []
    assert "36 " in preview["effect"] and "no money moves" in preview["next_step"]
    done = _ok(s.confirm(PAY, first, preview))
    assert done["applied"] is True and done["order"]["paid"] is False
    rest = _pay(order, 3600, method="cash", paid_on=israel_today().isoformat())
    preview = _ok(s.call(PAY, rest))
    assert "will be marked paid" in preview["effect"]
    assert _ok(s.confirm(PAY, rest, preview))["order"]["paid"] is True
    assert _payments(s, order) == [2000, 3600]


def test_a_repeated_confirm_does_not_record_it_twice(s):
    order = stored_order(s.db, s.shop, "confirmed")
    args = _pay(order, 2000)
    preview = _ok(s.call(PAY, args))
    _ok(s.confirm(PAY, args, preview))
    again = _ok(s.confirm(PAY, args, preview))
    assert (again["applied"], again["already_applied"]) == (False, True)
    assert _payments(s, order) == [2000]
    # Nor after she deleted it on the order card.
    s.db.query(ProductOrderPayment).filter_by(order_id=order.id).delete()
    s.db.commit()
    assert _ok(s.confirm(PAY, args, preview))["already_applied"] is True
    assert _payments(s, order) == []


def test_two_confirms_at_once_record_one(s, monkeypatch):
    """The second read «no payments yet» before the first one's commit."""
    order = stored_order(s.db, s.shop, "confirmed")
    args = _pay(order, 2000)
    preview = _ok(s.call(PAY, args))
    real, reads = mcp_owner_payments._paid_so_far, []

    def recorded(db, order_id):
        reads.append(1)
        if len(reads) == 2:  # under the lock: the other confirm is in
            db.add(
                ProductOrderPayment(
                    order_id=order_id,
                    amount_agorot=2000,
                    method="bit",
                    paid_on=israel_today(),
                )
            )
            db.commit()
        return real(db, order_id)

    monkeypatch.setattr(mcp_owner_payments, "_paid_so_far", recorded)
    lost = _ok(s.confirm(PAY, args, preview))
    assert (lost["applied"], lost["already_applied"]) == (False, True)
    assert _payments(s, order) == [2000]


def test_a_used_confirmation_covers_only_its_own_payment(s):
    order, other = (stored_order(s.db, s.shop, "confirmed") for _ in range(2))
    args = _pay(order, 2000)
    preview = _ok(s.call(PAY, args))
    _ok(s.confirm(PAY, args, preview))
    for changed in (
        _pay(other, 2000),
        _pay(order, 3000),
        _pay(order, 2000, method="cash"),
    ):
        assert "does not match" in _error(s.confirm(PAY, changed, preview))
    assert (_payments(s, order), _payments(s, other)) == ([2000], [])


def test_another_payment_in_between_is_not_taken_for_this_one(s):
    order = stored_order(s.db, s.shop, "confirmed")
    args = _pay(order, 2000)
    old = _ok(s.call(PAY, args))
    more = _pay(order, 1000)
    _ok(s.confirm(PAY, more, _ok(s.call(PAY, more))))
    assert "does not match" in _error(s.confirm(PAY, args, old))
    assert _payments(s, order) == [1000]


def test_more_than_the_order_is_pointed_out(s):
    order = stored_order(s.db, s.shop, "confirmed")
    assert "44 " in _ok(s.call(PAY, _pay(order, 10_000)))["effect"]


@pytest.mark.parametrize(
    ("status", "over"),
    [
        ("pending", {}),
        ("cancelled", {}),
        (
            "confirmed",
            {"paid_on": (israel_today() + timedelta(days=2)).isoformat()},
        ),
        ("confirmed", {"method": "cheque"}),
        ("confirmed", {"amount_agorot": 0}),
        ("confirmed", {"amount_agorot": 20.5}),
    ],
)
def test_what_cannot_be_recorded_is_refused_at_the_preview(s, status, over):
    order = stored_order(s.db, s.shop, status)
    assert _error(s.call(PAY, {**_pay(order, 2000), **over}))
    assert _payments(s, order) == []


def test_another_business_order_is_not_found(s):
    order = stored_order(s.db, Shop(s.db), "confirmed")
    assert "No order" in _error(s.call(PAY, _pay(order, 2000)))


# ----------------------------------------------------------------- add_order


def _order_args(s, **over):
    return {
        "items": [{"product_id": str(s.shop.bread.id), "qty": 2}],
        "fulfilment": "pickup",
        "slot_start": slot_of(s.client, s.shop),
        "customer_name": NAME,
        "phone": PHONE,
        **over,
    }


def _orders(s):
    s.db.expire_all()
    return s.db.query(ProductOrder).filter_by(producer_id=s.shop.producer.id).all()


def test_a_phone_order_is_added_confirmed_and_nobody_is_told(s):
    args = _order_args(
        s, free_items=[{"name": "מגש פירות", "qty": 1, "unit_price_agorot": 9000}]
    )
    preview = _ok(s.call(ADD, args))
    assert preview["total"].startswith("146 ") and _orders(s) == []
    done = _ok(s.confirm(ADD, args, preview))
    assert done["applied"] is True and done["already_applied"] is False
    (order,) = _orders(s)
    assert (order.status, order.source) == ("confirmed", "owner")
    assert (order.customer_name, order.user_id) == (NAME, None)
    assert order.estimated_total_agorot == 14_600
    assert (
        s.db.query(ProductOrderNotification).filter_by(order_id=order.id).count() == 0
    )


def test_one_confirm_makes_one_order(s):
    args = _order_args(s)
    preview = _ok(s.call(ADD, args))
    _ok(s.confirm(ADD, args, preview))
    again = _ok(s.confirm(ADD, args, preview))
    assert (again["applied"], again["already_applied"]) == (False, True)
    assert len(_orders(s)) == 1


def test_what_changed_after_the_preview_needs_a_new_one(s):
    args = _order_args(s)
    preview = _ok(s.call(ADD, args))
    more = {**args, "items": [{"product_id": str(s.shop.bread.id), "qty": 3}]}
    other_phone = {**args, "phone": "0527654321"}
    for changed in (more, other_phone):
        _error(s.confirm(ADD, changed, preview))
    s.shop.bread.price_min = 40
    s.db.commit()
    _error(s.confirm(ADD, args, preview))
    assert _orders(s) == []


def test_name_phone_and_address_are_in_no_answer(s):
    _delivers(s.db, s.shop, fee=20)
    args = _order_args(
        s,
        note="אלרגית לאגוזים",
        fulfilment="delivery",
        slot_start=slot_of(s.client, s.shop, "delivery"),
        delivery_city="חיפה",
        delivery_address=STREET,
    )
    preview = _ok(s.call(ADD, args))
    done = _ok(s.confirm(ADD, args, preview))
    (order,) = _orders(s)
    assert (order.fulfilment, order.delivery_address) == ("delivery", STREET)
    assert preview["delivery_fee"].startswith("20 ")
    assert preview["total"].startswith("76 ")
    for answer in (preview, done):
        for told in (NAME, "1234567", "אלרגית", STREET):
            assert told not in str(answer)


def test_another_press_that_lands_mid_check_is_answered_with_its_order(s, monkeypatch):
    """The first press commits after the second looked for its order."""
    args = _order_args(s)
    preview = _ok(s.call(ADD, args))
    _ok(s.confirm(ADD, args, preview))
    real, looks = mcp_owner_order_add._added_with, []

    def late(ctx, key):
        looks.append(1)
        return None if len(looks) == 1 else real(ctx, key)

    monkeypatch.setattr(mcp_owner_order_add, "_added_with", late)
    assert _ok(s.confirm(ADD, args, preview))["already_applied"] is True
    assert len(_orders(s)) == 1


def test_a_price_that_moves_before_the_write_adds_nothing(s, monkeypatch):
    args = _order_args(s)
    preview = _ok(s.call(ADD, args))
    real = mcp_owner_order_add.check_order

    def then_moves(*a, **kw):
        checked = real(*a, **kw)
        s.shop.bread.price_min = s.shop.bread.price_max = 40
        s.db.commit()
        return checked

    monkeypatch.setattr(mcp_owner_order_add, "check_order", then_moves)
    assert "המחיר השתנה" in _error(s.confirm(ADD, args, preview))
    assert _orders(s) == []


def test_weighed_goods_say_the_total_is_an_estimate(s):
    cheese = [{"product_id": str(s.shop.cheese.id), "qty": 1}]
    assert _ok(s.call(ADD, _order_args(s, items=cheese)))["total_is_estimate"] is True
    assert _ok(s.call(ADD, _order_args(s)))["total_is_estimate"] is False


def test_alcohol_is_left_to_the_dashboard(s):
    from app.models.product_orders import ProducerOrderSettings

    s.db.query(ProducerOrderSettings).filter_by(producer_id=s.shop.producer.id).update(
        {"alcohol_licensed": True}
    )
    s.db.commit()
    wine = [{"product_id": str(s.shop.wine.id), "qty": 1}]
    assert "18" in _error(
        s.call(
            ADD,
            _order_args(
                s,
                items=wine,
                slot_start=slot_of(s.client, s.shop, alcohol_ok=True),
            ),
        )
    )


@pytest.mark.parametrize("tool", [PAY, ADD])
def test_each_tool_has_the_dashboards_hourly_limit(s, monkeypatch, tool):
    order = stored_order(s.db, s.shop, "confirmed")
    args = _pay(order, 2000) if tool == PAY else _order_args(s)
    module = mcp_owner_payments if tool == PAY else mcp_owner_order_add
    preview = _ok(s.call(tool, args))
    asked = []
    monkeypatch.setattr(module, "_attempt_ok", lambda *a: asked.append(a) or False)
    assert "this hour" in _error(s.confirm(tool, args, preview))
    limit = "240/hour" if tool == PAY else "60/hour"
    assert asked == [((tool, limit), s.shop.producer.id)]
    assert _payments(s, order) == [] and len(_orders(s)) == 1


@pytest.mark.parametrize("tool", [PAY, ADD])
def test_a_second_press_of_her_button_says_saved(s, tool):
    """«Not saved» here would make her ask again, and pay or order twice."""
    order = stored_order(s.db, s.shop, "confirmed")
    args = _pay(order, 2000) if tool == PAY else _order_args(s)
    ctx = owner_assistant_tools.dashboard_context(s.db, s.shop.owner, s.shop.producer)
    text, is_error, change = owner_assistant_tools.run_for_model(ctx, tool, args)
    assert is_error is False
    assert ("Say which order" if tool == PAY else "Read back") in text
    body = OwnerConfirmRequest(
        tool=tool, arguments=change.arguments, confirm_token=change.confirm_token
    )
    press = inspect.unwrap(chat_owner.owner_chat_confirm)
    for _ in range(2):
        out = press(SimpleNamespace(), body, s.shop.owner, s.db)
        assert (out.ok, out.reply) == (True, chat_owner.LINES["he"]["change_saved"])
    assert len(_orders(s)) == (1 if tool == PAY else 2)
    assert _payments(s, order) == ([2000] if tool == PAY else [])


def test_no_slot_lists_the_free_times_and_adds_nothing(s):
    args = _order_args(s)
    start = args.pop("slot_start")
    out = _ok(s.call(ADD, args))
    assert "confirm_token" not in out and out["slots"]
    assert _orders(s) == []
    assert {slot["fulfilment"] for slot in out["slots"]} == {"pickup"}
    assert out["later_slots"] > 0  # the list is cut, and says so
    # A listed start is taken as it is (the second: the first can begin meanwhile).
    assert start
    assert _ok(s.call(ADD, {**args, "slot_start": out["slots"][1]["start"]}))["preview"]


def test_her_minimum_does_not_bind_her(s):
    from app.models.product_orders import ProducerOrderSettings

    s.db.query(ProducerOrderSettings).filter_by(producer_id=s.shop.producer.id).update(
        {"min_order_agorot": 50_000}
    )
    s.db.commit()
    assert _ok(s.call(ADD, _order_args(s)))["preview"] is True


@pytest.mark.parametrize(
    "over",
    [
        {"items": []},
        {"phone": "12345678901"},
        {"customer_name": "1"},
        {"customer_name": "רו\x00נית"},
        {"slot_start": "2020-01-01T10:00:00+02:00"},
        {"slot_start": "2027-01-01T10:00:00"},
        {"fulfilment": "delivery"},
        {"fulfilment": "delivery", "delivery_address": STREET},
        {"producer_id": "x"},
        {"age_declared": True},
    ],
)
def test_a_bad_order_is_refused_at_the_preview(s, over):
    _error(s.call(ADD, _order_args(s, **over)))
    assert _orders(s) == []


def test_another_business_product_is_refused(s):
    other = Shop(s.db)
    items = [{"product_id": str(other.bread.id), "qty": 1}]
    assert _error(s.call(ADD, _order_args(s, items=items)))
    assert _orders(s) == []


def test_the_dashboard_assistant_gets_both_with_a_button():
    assert {PAY, ADD} <= owner_assistant_tools.WRITE_TOOLS


def test_a_day_order_asks_for_the_agreed_hour_and_keeps_it(s):
    """The order is born confirmed: with no hour nothing ever sets one."""
    s.db.query(ProducerOrderSettings).filter_by(producer_id=s.shop.producer.id).update(
        {"time_mode": "day"}
    )
    s.db.commit()
    args = _order_args(s, slot_start=slot_of(s.client, s.shop, nth=1))
    assert "handover_from" in _error(s.call(ADD, args))
    args["handover_from"] = "17:30"
    preview = _ok(s.call(ADD, args))
    assert (preview["time_coordinated"], preview["handover_from"]) == (True, "17:30")
    # Her yes was to 17:30: another hour needs a new preview.
    _error(s.confirm(ADD, {**args, "handover_from": "18:30"}, preview))
    assert _orders(s) == []
    _ok(s.confirm(ADD, args, preview))
    (order,) = _orders(s)
    start = order.handover_start.astimezone(ISRAEL_TZ)
    assert (start.hour, start.minute) == (17, 30)
