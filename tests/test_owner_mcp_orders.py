"""Owner MCP order tools (services/mcp_owner_orders.py, refs MEH-2109).

An AI app the owner connected lists, reads, confirms, declines and proposes a
change to her orders, through the same moves as the dashboard, and every move
is preview-then-confirm.
"""

import uuid

import re

import pytest

from app.config import settings
from app.models.product_orders import ProductOrder, ProductOrderEvent, ProductOrderItem
from app.services import mcp_confirm_token, mcp_owner_orders
from _test_meh3263_order_route__common import PHONE_STORED, Shop, stored_order
from test_owner_mcp_oauth import _call, _code, _connect, _exchange, _pkce, _register


@pytest.fixture
def flag_on(monkeypatch):
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _shop_and_token(client, db):
    shop = Shop(db)
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _result(response):
    assert response.status_code == 200, response.text
    return response.json()["result"]


def _ok(response):
    result = _result(response)
    assert result["isError"] is False, result
    return result["structuredContent"]


def _error(response):
    result = _result(response)
    assert result["isError"] is True, result
    return result["content"][0]["text"]


def _status(db, order):
    db.expire_all()
    return db.get(ProductOrder, order.id).status


def test_list_orders_shows_her_open_orders_only(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    mine = stored_order(db, shop)
    stored_order(db, shop, status="declined")
    other = Shop(db)
    stored_order(db, other)
    body = _ok(_call(client, token, "list_orders"))
    assert [o["id"] for o in body["orders"]] == [str(mine.id)]
    assert body["total"] == 1
    declined = _ok(_call(client, token, "list_orders", {"status": "declined"}))
    assert declined["total"] == 1


def test_get_order_of_another_business_is_not_found(client, db, flag_on):
    _, token = _shop_and_token(client, db)
    other = Shop(db)
    theirs = stored_order(db, other)
    assert "No order" in _error(
        _call(client, token, "get_order", {"order_id": str(theirs.id)})
    )


def test_get_order_leaves_out_phone_and_address(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, delivery_address="הרצל 1")
    body = _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))
    text = str(body)
    assert PHONE_STORED not in text
    assert "הרצל 1" not in text
    # Her name too, until the owner switches it on (test_meh2109_customer_details_switch).
    assert "דנה" not in text


def test_confirm_previews_first_and_applies_only_with_the_token(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id)}
    preview = _ok(_call(client, token, "confirm_order", args))
    assert preview["preview"] is True and preview["applied"] is False
    assert _status(db, order) == "pending"
    # confirm=true without the token is refused, and changes nothing
    assert "preview" in _error(
        _call(client, token, "confirm_order", {**args, "confirm": True})
    )
    assert _status(db, order) == "pending"
    done = _ok(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["applied"] is True
    assert _status(db, order) == "confirmed"


def test_a_token_does_not_carry_to_another_order_or_move(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    first = stored_order(db, shop)
    second = stored_order(db, shop)
    preview = _ok(_call(client, token, "confirm_order", {"order_id": str(first.id)}))
    t = preview["confirm_token"]
    _error(
        _call(
            client,
            token,
            "confirm_order",
            {"order_id": str(second.id), "confirm": True, "confirm_token": t},
        )
    )
    _error(
        _call(
            client,
            token,
            "decline_order",
            {"order_id": str(first.id), "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, first) == "pending" and _status(db, second) == "pending"


def test_a_token_dies_when_the_order_changes(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id)}
    t = _ok(_call(client, token, "confirm_order", args))["confirm_token"]
    order.status = "change_proposed"
    order.proposal_note = "שינוי בזמן"
    db.commit()
    _error(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, order) == "change_proposed"


def test_a_token_expires(client, db, flag_on, monkeypatch):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id)}
    t = _ok(_call(client, token, "confirm_order", args))["confirm_token"]
    later = mcp_confirm_token.time.time() + mcp_confirm_token.CONFIRM_TTL + 1
    monkeypatch.setattr(mcp_confirm_token.time, "time", lambda: later)
    _error(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, order) == "pending"


def test_decline_with_a_note(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id), "note": "סגורים ביום הזה"}
    t = _ok(_call(client, token, "decline_order", args))["confirm_token"]
    _ok(
        _call(
            client,
            token,
            "decline_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, order) == "declined"


def test_propose_a_new_total(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id), "total_agorot": 6000, "note": "המחיר עלה השבוע"}
    t = _ok(_call(client, token, "propose_order_change", args))["confirm_token"]
    done = _ok(
        _call(
            client,
            token,
            "propose_order_change",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, order) == "change_proposed"
    assert done["order"]["proposal"]["total"] == "60 ₪"


def test_a_move_the_order_cannot_make_is_a_tool_error(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop, status="declined")
    args = {"order_id": str(order.id)}
    t = _ok(_call(client, token, "confirm_order", args))["confirm_token"]
    _error(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert _status(db, order) == "declined"


def test_ordering_switched_off_is_a_tool_error(client, db):
    shop, token = _shop_and_token(client, db)
    assert "not switched on" in _error(_call(client, token, "list_orders"))


def test_bad_order_id_and_unknown_argument(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    _error(_call(client, token, "get_order", {"order_id": "not-an-id"}))
    _error(_call(client, token, "get_order", {"order_id": str(uuid.uuid4())}))
    # A real order: with a made-up id «not found» would hide a missing check.
    order = stored_order(db, shop)
    args = {"order_id": str(order.id), "producer_id": "x"}
    assert "producer_id" in _error(_call(client, token, "decline_order", args))


def test_the_write_tools_need_the_write_scope(client, db, flag_on):
    shop = Shop(db)
    order = stored_order(db, shop)
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(client, shop.owner, client_id, challenge, scope="business:read")
    token = _exchange(client, client_id, code, verifier).json()["access_token"]
    assert "business:write" in _error(
        _call(client, token, "confirm_order", {"order_id": str(order.id)})
    )
    _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))


def test_an_applied_move_is_recorded_like_the_dashboard(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id)}
    t = _ok(_call(client, token, "confirm_order", args))["confirm_token"]
    _ok(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    db.expire_all()
    events = db.query(ProductOrderEvent).filter_by(order_id=order.id).all()
    assert [(e.to_status, e.actor, e.actor_user_id) for e in events] == [
        ("confirmed", "business", shop.owner.id)
    ]


@pytest.mark.parametrize("bad", ["²²²²²²²²²².abc", "{now}.é", "{now}", "x" * 300, 5])
def test_a_malformed_token_is_refused_not_a_crash(client, db, flag_on, bad):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    if isinstance(bad, str):
        bad = bad.replace("{now}", str(int(mcp_confirm_token.time.time())))
    args = {"order_id": str(order.id), "confirm": True, "confirm_token": bad}
    # The input schema (maxLength, type) refuses some before the handler does;
    # either way it is a refusal the AI app can act on, never a crash.
    error = _error(_call(client, token, "confirm_order", args))
    assert "preview" in error or "confirm_token" in error
    assert _status(db, order) == "pending"


def test_the_preview_says_what_will_be_applied(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id), "total_agorot": 6000, "note": "המחיר עלה השבוע"}
    preview = _ok(_call(client, token, "propose_order_change", args))
    assert preview["will_apply"] == {
        "slot_start": None,
        "total_agorot": 6000,
        "note": "המחיר עלה השבוע",
    }


def test_a_slot_without_offset_or_a_total_as_text_is_refused(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    oid = str(order.id)
    naive_slot = {
        "order_id": oid,
        "slot_start": "2026-12-06T10:00:00",
        "note": "שעה אחרת",
    }
    assert "offset" in _error(_call(client, token, "propose_order_change", naive_slot))
    # The input schema refuses a non-integer before the handler does; either
    # message is a refusal the AI app can act on.
    whole = re.compile(r"whole number|not of type .*integer")
    text_total = {"order_id": oid, "total_agorot": "6000", "note": "מחיר אחר"}
    assert whole.search(
        _error(_call(client, token, "propose_order_change", text_total))
    )
    bool_total = {"order_id": oid, "final_total_agorot": True}
    assert whole.search(_error(_call(client, token, "confirm_order", bool_total)))


def test_an_unexpected_failure_rolls_back_and_is_a_tool_error(
    client, db, flag_on, monkeypatch
):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id)}
    t = _ok(_call(client, token, "confirm_order", args))["confirm_token"]

    def boom(db_, order_id, actor, total):
        db_.get(ProductOrder, order_id).status = "confirmed"
        db_.flush()
        raise RuntimeError("database went away")

    monkeypatch.setattr(mcp_owner_orders.actions, "business_confirm", boom)
    msg = _error(
        _call(
            client,
            token,
            "confirm_order",
            {**args, "confirm": True, "confirm_token": t},
        )
    )
    assert "nothing was changed" in msg and "database" not in msg
    assert _status(db, order) == "pending"


def test_read_tools_refuse_unknown_arguments(client, db, flag_on):
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    for tool, args in (("list_orders", {}), ("get_order", {"order_id": str(order.id)})):
        text = _error(_call(client, token, tool, {**args, "producer_id": "x"}))
        assert "producer_id" in text, tool


def test_get_order_shows_the_add_ons_of_each_line(client, db, flag_on):
    # MEH-4572: the kitchen reads the add-ons from the order the AI summarises.
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    db.add(
        ProductOrderItem(
            order_id=order.id,
            product_id=shop.bread.id,
            name="כריך",
            unit_price_agorot=4100,
            qty=1,
            options=[
                {"group": "לחם", "name": "מלא", "price_agorot": 300},
                {"group": "תוספות", "name": "ביצה", "price_agorot": 400, "qty": 2},
            ],
        )
    )
    db.commit()
    body = _ok(_call(client, token, "get_order", {"order_id": str(order.id)}))
    assert body["items"][0]["options"] == [
        {"group": "לחם", "name": "מלא", "qty": 1},
        {"group": "תוספות", "name": "ביצה", "qty": 2},
    ]
    plain = stored_order(db, shop)
    db.add(
        ProductOrderItem(
            order_id=plain.id,
            product_id=shop.bread.id,
            name="כריך",
            unit_price_agorot=3000,
            qty=1,
        )
    )
    db.commit()
    assert (
        _ok(_call(client, token, "get_order", {"order_id": str(plain.id)}))["items"][0][
            "options"
        ]
        == []
    )


def test_a_refused_change_reads_as_the_validator_wrote_it(client, db, flag_on):
    # MEH-4467: this file had its own copy of the check, which left pydantic's
    # «Value error, » in front of the Hebrew sentence.
    shop, token = _shop_and_token(client, db)
    order = stored_order(db, shop)
    args = {"order_id": str(order.id), "note": "אי", "total_agorot": 100}
    text = _error(_call(client, token, "propose_order_change", args))
    assert "Value error" not in text
    assert "note: " in text
