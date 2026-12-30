"""Owner MCP: update_order_status and sold_out_for_day (refs MEH-2109).

Every mark of the order card goes through the dashboard's own move, preview
first; what the order cannot take is refused at the preview; «נגמר» for a day
previews exactly what it will do to each order.
"""

from datetime import timedelta

import pytest

from app.api_errors import detail_text
from app.models.models import Product
from app.models.product_order_payments import ProductOrderPayment
from app.models.product_orders import ProductOrderNotification
from app.models.product_order_repeats import ProductOrderRepeat
from app.services import mcp_owner_order_status, owner_assistant_tools
from app.services import product_order_actions as actions
from app.services import product_order_sold_out
from app.utils.clock import israel_today, utc_now
from _test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order
from test_meh4296_sold_out_day import BREAD, _cake, _day, _fresh, _line, _order
from test_owner_mcp_oauth import _call
from test_owner_mcp_orders import _error, _ok, _shop_and_token, flag_on  # noqa: F401

PAST = {
    "slot_start": utc_now() - timedelta(hours=3),
    "slot_end": utc_now() - timedelta(hours=2),
}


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
    _, done = _mark(client, token, order, action)
    assert done["applied"] is True
    assert _fresh(db, order).status == end
    assert PHONE_STORED not in str(done)


def test_a_parcel_leaves_with_its_number_and_gets_another(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, "confirmed", fulfilment="shipping")
    preview, _ = _mark(client, token, order, "handed", tracking_number="RR12345IL")
    assert "on its way" in preview["next_step"]
    assert _fresh(db, order).tracking_number == "RR12345IL"
    preview, _ = _mark(client, token, order, "tracking", tracking_number="RR99999IL")
    assert "No message is sent" in preview["next_step"]
    assert _fresh(db, order).tracking_number == "RR99999IL"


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
    assert "asked for a review a day later" in step("handed")
    order.source = "owner"
    db.commit()
    assert "does not write to the customer" in step("cancel")


@pytest.mark.parametrize(
    ("status", "action", "over", "words"),
    [
        ("pending", "cancel", {}, "decline_order"),
        ("pending", "ready", {}, "cannot be marked"),
        ("handed", "cancel", {}, "cannot be marked"),
        ("confirmed", "undo_no_show", {}, "not marked"),
        ("confirmed", "stop_repeat", {}, "no active weekly repeat"),
        ("declined", "paid", {}, "cannot be marked paid"),
        ("confirmed", "ready", {"fulfilment": "delivery"}, "במשלוח"),
        # Tomorrow's order: nobody could have missed it yet.
        ("confirmed", "no_show", {}, detail_text(actions.TOO_EARLY_NO_SHOW_DETAIL)),
    ],
)
def test_a_mark_it_cannot_take_is_refused_at_the_preview(  # noqa: PLR0913
    client,
    db,
    flag_on,
    status,
    action,
    over,
    words,  # noqa: F811
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, status, **over)
    args = {"order_id": str(order.id), "action": action}
    assert words in _error(_call(client, token, "update_order_status", args))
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
    assert "4821" not in str(preview)
    sent = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "4821" not in _error(_call(client, token, "update_order_status", sent))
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
            paid_on=utc_now().date(),
        )
    )
    db.commit()
    args = {"product_id": str(bread.id), "day": _day(mixed)}
    preview = _ok(_call(client, token, "sold_out_for_day", args))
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
    for answer in (preview, _ok(_call(client, token, "sold_out_for_day", signed))):
        assert answer["counts"]["asked"] == 1
        assert "spoken to" in answer["orders"][0]["effect"]
    assert _fresh(db, order).status == "confirmed"
    assert len(_fresh(db, order).items) == 1


def test_a_new_order_voids_the_sold_out_preview(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    first = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    args = {"product_id": str(shop.bread.id), "day": _day(first)}
    signed = _ok(_call(client, token, "sold_out_for_day", args))["confirm_token"]
    _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    sent = {**args, "confirm": True, "confirm_token": signed}
    assert "does not match" in _error(_call(client, token, "sold_out_for_day", sent))
    assert _fresh(db, first).status == "confirmed"


def test_sold_out_refuses_a_far_day_and_a_foreign_product(client, db, flag_on):  # noqa: F811
    shop, token = _shop_and_token(client, db)
    order = _order(db, shop, "confirmed", [_line(shop.bread, BREAD)])
    far = utc_now().date() + timedelta(
        days=product_order_sold_out.SOLD_OUT_MAX_DAYS_AHEAD + 5
    )
    mine = str(shop.bread.id)
    _error(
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
    assert db.get(ProductOrderRepeat, repeat.id).state == "stopped"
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
