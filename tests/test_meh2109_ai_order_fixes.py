"""MEH-2109: the four findings of the 13/12 staging run through Claude.

1. Every time an MCP tool returns is Israel local time, never «+00:00».
2. A repeated confirm says it sent nothing new (already_sent).
3. The owner's order list says which app sent the order (via_app).
(4, the chat launcher over the consent buttons, is a frontend test.)
"""

from datetime import UTC, date, datetime

from app.utils.clock import israel_iso
from tests.test_meh2109_customer_order_tools import (  # noqa: F401 — `on` is a fixture
    _buyer,
    _call,
    _cart,
    _connect,
    _ok,
    _shop,
    on,
)


def test_israel_iso_moves_utc_to_israel_with_its_offset():
    winter = datetime(2026, 12, 13, 8, 0, tzinfo=UTC)
    assert israel_iso(winter) == "2026-12-13T10:00:00+02:00"
    summer = datetime(2026, 7, 1, 8, 0, tzinfo=UTC)
    assert israel_iso(summer) == "2026-07-01T11:00:00+03:00"


def test_israel_iso_reads_a_naive_value_as_utc_and_passes_dates():
    assert israel_iso(datetime(2026, 12, 13, 8, 0)) == "2026-12-13T10:00:00+02:00"
    assert israel_iso(date(2026, 12, 13)) == "2026-12-13"
    assert israel_iso(None) is None


def _times(value, out):
    if isinstance(value, dict):
        for item in value.values():
            _times(item, out)
    elif isinstance(value, list):
        for item in value:
            _times(item, out)
    elif isinstance(value, str) and len(value) > 18 and value[10:11] == "T":
        out.append(value)
    return out


def _send(client, db):
    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    confirmed = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    return shop, token, confirmed, _ok(_call(client, token, "send_order", confirmed))


def test_order_times_come_back_in_israel_time(client, db, on):
    _shop_, token, _confirmed, sent = _send(client, db)
    order_id = sent["order"]["id"]
    seen = _times(sent, [])
    seen = _times(_ok(_call(client, token, "get_my_order", {"order_id": order_id})), seen)
    seen = _times(_ok(_call(client, token, "list_my_orders")), seen)
    assert seen, "no time was returned, so nothing was checked"
    utc = [t for t in seen if t.endswith("+00:00") or t.endswith("Z")]
    assert utc == []
    assert all(t.endswith(("+02:00", "+03:00")) for t in seen), seen


def test_a_repeated_confirm_says_nothing_new_was_sent(client, db, on):
    _shop_, token, confirmed, sent = _send(client, db)
    assert sent["applied"] is True and sent["already_sent"] is False
    again = _ok(_call(client, token, "send_order", confirmed))
    assert again["order"]["id"] == sent["order"]["id"]
    assert again["applied"] is False and again["already_sent"] is True


def test_the_owner_sees_which_app_sent_the_order(client, db, on):
    shop, _token, _confirmed, sent = _send(client, db)
    res = client.get("/producers/me/product-orders", headers=shop.headers)
    assert res.status_code == 200, res.text
    orders = {o["id"]: o for o in res.json()["orders"]}
    assert orders[sent["order"]["id"]]["via_app"] == "Claude"


def test_a_concurrent_retry_that_wins_the_race_is_reported_as_already_sent(
    client, db, on, monkeypatch
):
    """The fresh reviewer's race: a second identical confirm makes the order
    between this call's start and its create. The answer must come from the
    create (under its phone lock), not from a check made before it."""
    from app.services import mcp_customer_orders as tools

    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    confirmed = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}

    real = tools.create_order

    def other_retry_first(*args, **kwargs):
        real(*args, **kwargs)  # the concurrent retry lands first
        return real(*args, **kwargs)

    monkeypatch.setattr(tools, "create_order", other_retry_first)
    late = _ok(_call(client, token, "send_order", confirmed))
    assert late["already_sent"] is True and late["applied"] is False
