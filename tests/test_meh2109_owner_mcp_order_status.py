"""Owner MCP: update_order_status and sold_out_for_day (refs MEH-2109).

Every mark of the order card goes through the dashboard's own move, preview
first; what the order cannot take is refused at the preview; «נגמר» for a day
previews exactly what it will do to each order.
"""

import re
import uuid
from datetime import timedelta
from types import SimpleNamespace

import json
import pytest

from app import pricing
from app.api_errors import detail_text
from app.models.models import Product
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrderEvent, ProductOrderNotification
from app.models.product_order_repeats import ProductOrderRepeat
from app.services import mcp_owner_order_status, owner_assistant_tools
from app.services import product_order_actions as actions
from app.services import product_order_sold_out
from app.utils.clock import israel_today, utc_now
from tests._test_order_messages__common import order_messages_on  # noqa: F401 — fixture
from _test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order
from test_meh4296_sold_out_day import BREAD, _cake, _day, _fresh, _line, _order
from test_owner_mcp_oauth import _call
from test_owner_mcp_orders import _error, _ok, _shop_and_token, flag_on  # noqa: F401

PAST = {
    "slot_start": utc_now() - timedelta(hours=3),
    "slot_end": utc_now() - timedelta(hours=2),
}


# The code as a value of its own. The answer also holds a time in microseconds,
# an order id and a signed token, where the same four digits can turn up.
SHOWN_CODE = re.compile(r"(?<![\w-])4821(?![\w-])")


def _mark(client, token, order, action, **more):
    """Preview, then confirm; returns both answers."""
    args = {"order_id": str(order.id), "action": action, **more}
    preview = _ok(_call(client, token, "update_order_status", args))
    done = _ok(
        _call(
            client,
            token,
            "update_order_status",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    return preview, done


@pytest.mark.parametrize(
    ("start", "action", "end", "over"),
    [
        ("confirmed", "ready", "ready", {}),
        ("ready", "handed", "handed", {}),
        ("confirmed", "cancel", "cancelled", {}),
        ("confirmed", "no_show", "no_show", PAST),
    ],
)
def test_each_mark_moves_the_order(client, db, flag_on, start, action, end, over):  # noqa: F811, PLR0913
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, start, **over)
    args = {"order_id": str(order.id), "action": action}
    preview = _ok(_call(client, token, "update_order_status", args))
    assert preview["preview"] is True and _fresh(db, order).status == start
    assert preview["action"] == mcp_owner_order_status._ACTIONS[action]
    _, done = _mark(client, token, order, action)
    assert done["applied"] is True
    assert _fresh(db, order).status == end
    assert PHONE_STORED not in str(done)


def test_a_parcel_leaves_with_its_number_and_gets_another(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed", fulfilment="shipping")
    preview, _ = _mark(client, token, order, "handed", tracking_number="RR12345IL")
    assert "not told that the parcel left" in preview["next_step"]
    assert _fresh(db, order).tracking_number == "RR12345IL"
    preview, _ = _mark(client, token, order, "tracking", tracking_number="RR99999IL")
    assert "No message is sent" in preview["next_step"]
    assert _fresh(db, order).tracking_number == "RR99999IL"


def test_once_the_messages_are_on_the_answers_say_so(
    client, db, flag_on, order_messages_on  # noqa: F811
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed", fulfilment="shipping")
    args = {"order_id": str(order.id), "action": "handed"}
    step = _ok(_call(client, token, "update_order_status", args))["next_step"]
    assert "told that the parcel is on its way" in step
    order.fulfilment = "pickup"
    db.commit()
    step = _ok(_call(client, token, "update_order_status", args))["next_step"]
    assert "asked for a review a day later" in step


def test_a_no_show_can_be_taken_back(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed", **PAST)
    preview, _ = _mark(client, token, order, "no_show")
    assert "within 90 days" in preview["next_step"]
    _mark(client, token, order, "undo_no_show")
    assert _fresh(db, order).status == "confirmed"


def test_paid_and_back(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed")
    preview, done = _mark(client, token, order, "paid")
    assert "no money moves" in preview["next_step"]
    assert done["order"]["paid"] is True
    assert _fresh(db, order).paid_at is not None
    _mark(client, token, order, "unpaid")
    assert _fresh(db, order).paid_at is None


def test_the_preview_says_who_is_told(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed")

    def step(action):
        args = {"order_id": str(order.id), "action": action}
        return _ok(_call(client, token, "update_order_status", args))["next_step"]

    assert "The customer is told" in step("cancel")
    assert "review by email" in step("handed")
    order.source = "owner"
    db.commit()
    assert "does not write to the customer" in step("cancel")
    assert "review by email" not in step("handed")


@pytest.mark.parametrize("asked", [True, False])
def test_the_no_show_preview_says_it_closes_and_whether_she_is_asked(
    client,
    db,
    flag_on,  # noqa: F811
    monkeypatch,
    asked,
):
    monkeypatch.setattr(pricing, "BUYER_REPORTS_OPEN", asked)
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed", **PAST)
    args = {"order_id": str(order.id), "action": "no_show"}
    told = _ok(_call(client, token, "update_order_status", args))["effect"]
    assert "closes the order" in told and "within 90 days" in told
    assert ("asked by email" in told) is asked
    assert ("not told" in told) is not asked


def test_the_note_of_a_cancel_is_kept(client, db, flag_on):  # noqa: F811
    """It is what the customer reads as the reason."""
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed")
    _mark(client, token, order, "cancel", note="התנור התקלקל")
    event = db.query(ProductOrderEvent).filter_by(order_id=order.id).one()
    assert (event.to_status, event.note) == ("cancelled", "התנור התקלקל")


@pytest.mark.parametrize(
    ("status", "action", "over", "words"),
    [
        ("pending", "cancel", {}, "decline_order"),
        ("pending", "ready", {}, "cannot be marked"),
        ("handed", "cancel", {}, "cannot be marked cancel."),
        ("confirmed", "undo_no_show", {}, "not marked"),
        ("confirmed", "stop_repeat", {}, "no active weekly repeat"),
        ("declined", "paid", {}, "cannot be marked paid"),
        ("confirmed", "ready", {"fulfilment": "delivery"}, "במשלוח"),
        ("confirmed", "ready", {"fulfilment": "shipping"}, "במשלוח"),
        # Tomorrow's order: nobody could have missed it yet.
        ("confirmed", "no_show", {}, detail_text(actions.TOO_EARLY_NO_SHOW_DETAIL)),
    ],
)
def test_a_mark_it_cannot_take_is_refused_at_the_preview(  # noqa: PLR0913
    client,
    db,
    flag_on,  # noqa: F811
    status,
    action,
    over,
    words,
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, status, **over)
    args = {"order_id": str(order.id), "action": action}
    said = _error(_call(client, token, "update_order_status", args))
    # The answer is JSON, so a quotation mark in it is written with a backslash.
    assert json.dumps(words, ensure_ascii=False)[1:-1] in said
    # The way out it names is the way out of this case only.
    assert ("decline_order" in said) is (words == "decline_order")
    assert _fresh(db, order).status == status


def test_a_token_for_one_mark_does_not_apply_another(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed")
    args = {"order_id": str(order.id), "action": "ready"}
    signed = _ok(_call(client, token, "update_order_status", args))["confirm_token"]
    _error(
        _call(
            client,
            token,
            "update_order_status",
            {**args, "action": "cancel", "confirm": True, "confirm_token": signed},
        )
    )
    assert _fresh(db, order).status == "confirmed"


def test_the_pickup_code_is_checked_and_never_shown(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "ready", pickup_code="4821")
    args = {"order_id": str(order.id), "action": "handed", "pickup_code": "1111"}
    preview = _ok(_call(client, token, "update_order_status", args))
    assert SHOWN_CODE.search(str({"code": "4821"}))
    assert not SHOWN_CODE.search(str(preview))
    sent = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert not SHOWN_CODE.search(
        _error(_call(client, token, "update_order_status", sent))
    )
    assert _fresh(db, order).status == "ready"
    _mark(client, token, order, "handed", pickup_code="4821")
    assert _fresh(db, order).status == "handed"


def test_arguments_that_do_not_belong_to_the_mark(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed")
    oid = str(order.id)
    for args, words in (
        ({"action": "ready", "note": "היי"}, "note goes only with cancel"),
        ({"action": "ready", "pickup_code": "1111"}, "pickup_code goes only"),
        ({"action": "explode"}, "explode"),
        ({}, "action"),
    ):
        sent = {"order_id": oid, **args}
        assert words in _error(_call(client, token, "update_order_status", sent))


def test_another_business_order_is_not_found(client, db, flag_on):  # noqa: F811
    _, token = _shop_and_token(client, db)
    theirs = stored_order(db, Shop(db), "confirmed")
    args = {"order_id": str(theirs.id), "action": "ready"}
    assert "No order" in _error(_call(client, token, "update_order_status", args))


# --- sold_out_for_day


def test_sold_out_previews_each_order_then_does_exactly_that(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    cake = _cake(db, shop)
    bread = shop.bread
    mixed = _order(db, shop, "confirmed", [_line(bread, BREAD), _line(cake, 9000)])
    only = _order(db, shop, "confirmed", [_line(bread, BREAD)])
    paid = _order(db, shop, "confirmed", [_line(bread, BREAD), _line(cake, 9000)])
    db.add(
        ProductOrderPayment(
            order_id=paid.id,
            amount_agorot=1000,
            method="cash",
            paid_on=israel_today(),
        )
    )
    db.commit()
    args = {"product_id": str(bread.id), "day": _day(mixed)}
    preview = _ok(_call(client, token, "sold_out_for_day", args))
    assert bread.name in preview["action"] and args["day"] in preview["action"]
    assert preview["will_apply"] == args
    assert (preview["before"], preview["after"]) == (
        {"in_stock": True},
        {"in_stock": False},
    )
    effects = {o["id"]: o["effect"] for o in preview["orders"]}
    assert "comes off" in effects[str(mixed.id)]
    assert "closed" in effects[str(only.id)]
    assert "Left as it is" in effects[str(paid.id)]
    assert preview["counts"] == {"closed": 1, "asked": 0, "skipped": 1, "changed": 1}
    assert "until" in preview["effect"]
    assert _fresh(db, only).status == "confirmed"
    assert db.get(Product, bread.id).in_stock is not False
    done = _ok(
        _call(
            client,
            token,
            "sold_out_for_day",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["counts"] == {"closed": 1, "asked": 0, "skipped": 1, "changed": 1}
    assert [o["id"] for o in done["orders"]] == [str(only.id), str(mixed.id)]
    assert done["not_shown"] == 0
    effects = {o["id"]: o["effect"] for o in done["orders"]}
    assert "closed" in effects[str(only.id)] and "comes off" in effects[str(mixed.id)]
    assert "suggest that she writes" in done["note"]
    assert _fresh(db, only).status == "cancelled"
    assert len(_fresh(db, mixed).items) == 1
    assert db.get(Product, bread.id).in_stock is False
    owed = db.query(ProductOrderNotification).filter_by(order_id=only.id).count()
    assert owed > 0


def test_a_buyer_who_asked_for_a_word_first_is_left_and_named(client, db, flag_on):  # noqa: F811
    """MEH-4875: she chose what happens when something runs out."""
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    order.runs_out = "ask"
    db.commit()
    args = {"product_id": str(shop.bread.id), "day": _day(order)}
    preview = _ok(_call(client, token, "sold_out_for_day", args))
    signed = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    done = _ok(_call(client, token, "sold_out_for_day", signed))
    for answer in (preview, done):
        assert answer["counts"]["asked"] == 1
        assert "spoken to" in answer["orders"][0]["effect"]
    assert done["note"] is None  # no order changed, so nobody to write to
    assert _fresh(db, order).status == "confirmed"
    assert len(_fresh(db, order).items) == 1


def test_a_closed_order_says_who_tells_the_customer(client, db, flag_on):  # noqa: F811
    """The site writes to a customer who ordered on it; one the business added
    by hand hears it only from her."""
    shop, token = _shop_and_token(client, db)
    site, hers = (
        _order(db, shop, "confirmed", [_line(shop.bread, BREAD)], source=source)
        for source in ("site", "owner")
    )
    args = {"product_id": str(shop.bread.id), "day": _day(site)}
    preview = _ok(_call(client, token, "sold_out_for_day", args))
    effects = {o["id"]: o["effect"] for o in preview["orders"]}
    assert "she should tell them" in effects[str(hers.id)]
    assert "she should tell them" not in effects[str(site.id)]
    assert preview["not_shown"] == 0


def test_a_day_order_in_the_sold_out_list_says_its_hour_is_open(client, db, flag_on):  # noqa: F811
    """MEH-4821: its slot_start is the start of a day, not an hour to say."""
    shop, token = _shop_and_token(client, db)
    order = _order(
        db, shop, "pending", [_line(shop.bread, BREAD)], time_coordinated=True
    )
    args = {"product_id": str(shop.bread.id), "day": _day(order)}
    ((listed),) = _ok(_call(client, token, "sold_out_for_day", args))["orders"]
    assert (listed["time_coordinated"], listed["agreed_start"]) == (True, None)


def test_sold_out_locks_the_business_and_signs_the_log(
    client,
    db,
    flag_on,  # noqa: F811
    monkeypatch,
):
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    args = {"product_id": str(shop.bread.id), "day": _day(order)}
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    locked, lock = [], actions.lock_business
    monkeypatch.setattr(
        actions, "lock_business", lambda s, who: (locked.append(who), lock(s, who))[1]
    )
    sent = {**args, "confirm": True, "confirm_token": signed}
    done = _ok(_call(client, token, "sold_out_for_day", sent))
    assert (done["preview"], done["applied"]) == (False, True)
    assert locked and set(locked) == {shop.producer.id}
    event = db.query(ProductOrderEvent).filter_by(order_id=order.id).one()
    assert (event.actor, event.actor_user_id) == ("business", shop.owner.id)


def test_a_new_order_voids_the_sold_out_preview(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    first = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    args = {"product_id": str(shop.bread.id), "day": _day(first)}
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(_call(client, token, "sold_out_for_day", sent))
    assert _fresh(db, first).status == "confirmed"


@pytest.mark.parametrize("changed", ["the order", "the product"])
def test_a_change_after_the_sold_out_preview_voids_it(client, db, flag_on, changed):  # noqa: F811
    """She said yes to what she was shown, not to what it became since."""
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    args = {"product_id": str(shop.bread.id), "day": _day(order)}
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    if changed == "the order":
        order.updated_at = order.updated_at + timedelta(minutes=1)
    else:
        db.get(Product, shop.bread.id).in_stock = False
    db.commit()
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(_call(client, token, "sold_out_for_day", sent))
    assert _fresh(db, order).status == "confirmed"


def test_sold_out_refuses_a_far_day_and_a_foreign_product(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    far = israel_today() + timedelta(
        days=product_order_sold_out.SOLD_OUT_MAX_DAYS_AHEAD + 5
    )
    mine = str(shop.bread.id)
    assert "רק להיום או לימים הקרובים" in _error(
        _call(
            client,
            token,
            "sold_out_for_day",
            {"product_id": mine, "day": far.isoformat()},
        )
    )
    theirs = str(Shop(db).bread.id)
    assert "No such product" in _error(
        _call(
            client,
            token,
            "sold_out_for_day",
            {"product_id": theirs, "day": _day(order)},
        )
    )


def test_a_long_day_shows_a_part_and_counts_all(client, db, flag_on, monkeypatch):  # noqa: F811
    monkeypatch.setattr(mcp_owner_order_status, "_SHOWN_MAX", 1)
    shop, token = _shop_and_token(client, db)
    cake = _cake(db, shop)
    mixed = _order(db, shop, "confirmed", [_line(shop.bread, BREAD), _line(cake, 9000)])
    only = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    args = {"product_id": str(shop.bread.id), "day": _day(mixed)}
    preview = _ok(_call(client, token, "sold_out_for_day", args))
    # The one that will be closed is the one shown.
    assert [o["id"] for o in preview["orders"]] == [str(only.id)]
    assert preview["not_shown"] == 1
    assert preview["counts"]["changed"] == 1
    # One more of each kind: every kind counts towards what is not shown.
    asked = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    asked.runs_out = "ask"
    db.commit()
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    sent = {**args, "confirm": True, "confirm_token": signed}
    done = _ok(_call(client, token, "sold_out_for_day", sent))
    assert (len(done["orders"]), done["not_shown"]) == (1, 2)


def test_a_sold_out_token_works_once(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    args = {"product_id": str(shop.bread.id), "day": israel_today().isoformat()}
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    sent = {**args, "confirm": True, "confirm_token": signed}
    _ok(_call(client, token, "sold_out_for_day", sent))
    db.expire_all()
    db.get(Product, shop.bread.id).in_stock = True
    db.commit()
    assert "does not match" in _error(_call(client, token, "sold_out_for_day", sent))
    assert db.get(Product, shop.bread.id).in_stock is True


def test_stop_repeat_stops_it(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    repeat = ProductOrderRepeat(
        producer_id=shop.producer.id,
        customer_name="דנה לוי",
        customer_phone=PHONE_STORED,
        fulfilment="pickup",
        items=[{"product_id": str(shop.bread.id), "variant_id": None, "qty": 1}],
        last_slot_start=utc_now() + timedelta(days=1),
    )
    db.add(repeat)
    db.commit()
    order = stored_order(db, shop, "confirmed", repeat_id=repeat.id)
    _mark(client, token, order, "stop_repeat")
    db.expire_all()
    stopped = db.get(ProductOrderRepeat, repeat.id)
    assert (stopped.state, stopped.stopped_by) == ("stopped", "business")
    assert _fresh(db, order).status == "confirmed"


def test_the_dashboard_assistant_hears_the_effect_and_no_name(client, db, flag_on):  # noqa: F811
    """It swaps next_step for its own, so what she must know has its own field."""
    shop = Shop(db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)], **PAST)
    ctx = owner_assistant_tools.dashboard_context(db, shop.owner, shop.producer)
    for name, args, words in (
        (
            "update_order_status",
            {"order_id": str(order.id), "action": "no_show"},
            "within 90 days",
        ),
        (
            "sold_out_for_day",
            {"product_id": str(shop.bread.id), "day": israel_today().isoformat()},
            "stays out of stock",
        ),
    ):
        text, is_error, change = owner_assistant_tools.run_for_model(ctx, name, args)
        assert not is_error, text
        assert words in text
        assert "דנה לוי" not in text
        assert change is not None and change.tool == name


def test_the_yes_is_bound_to_the_very_orders_she_was_shown():
    """Two orders can be changed in the same moment, so the time alone is not
    enough: another order in the plan is another plan."""
    product, changed = SimpleNamespace(in_stock=True), utc_now()
    shown, other = (
        SimpleNamespace(id=uuid.uuid4(), updated_at=changed) for _ in range(2)
    )
    bound = mcp_owner_order_status._bound_plan(product, [(shown, "decline")])
    assert bound == mcp_owner_order_status._bound_plan(product, [(shown, "decline")])
    assert bound != mcp_owner_order_status._bound_plan(product, [(other, "decline")])
