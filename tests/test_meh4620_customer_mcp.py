"""MEH-4620: the customer MCP server, fixed after the 11/12 audit.

The send preview runs every check sending runs, so she never says yes to an
order the server then refuses; it shows the lines, prices, place and Israel
time. Her orders carry the day-order hour, her pay-ahead link, Hebrew status
and agorot. A retried confirm after the 10-minute replay window still finds
the order it sent, and a cancel or accept preview is refused when the move
cannot happen.
"""

import json
from datetime import timedelta
from pathlib import Path

from app.models.product_orders import ProductOrder
from app.services import mcp_customer_orders
from app.services.product_order_parcel import PARCEL_LEFT_TEXT
from tests._test_meh3263_order_route__common import stored_order
from tests.test_meh2109_customer_order_tools import (
    _buyer,
    _call,
    _cart,
    _connect,
    _count,
    _error,
    _ok,
    _shop,
)
from tests.test_meh2109_customer_order_tools import on as _on
from tests.test_meh2109_mcp_orders import _ok as _menu
from tests.test_meh2109_mcp_orders import _shop as _menu_shop
from tests.test_meh2109_mcp_orders import flag_on as _menu_flag_on

on = _on
menu_flag_on = _menu_flag_on
HE_JSON = Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json"


def test_a_slot_the_business_does_not_offer_is_refused_at_the_preview(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    shop = _shop(db)
    cart = _cart(client, shop, slot_start="2027-03-03T03:17:00+02:00")
    _error(_call(client, token, "send_order", cart))
    assert _count(db, me) == 0


def test_the_preview_shows_lines_prices_and_time_and_writes_nothing(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    shop = _shop(db)
    preview = _ok(_call(client, token, "send_order", _cart(client, shop)))
    line = preview["items"][0]
    assert line["name"] == "חלה" and line["qty"] == 2
    assert line["unit_price_agorot"] == 2800
    assert line["text"] == "2 × חלה"
    assert preview["total_agorot"] == 5600
    assert preview["slot_start"].endswith(("+02:00", "+03:00"))
    assert preview["slot_end"] is not None
    assert preview["time_coordinated"] is False
    assert _count(db, me) == 0


def test_a_retry_after_the_replay_window_finds_the_order_it_sent(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    cart = _cart(client, _shop(db))
    preview = _ok(_call(client, token, "send_order", cart))
    yes = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    sent = _ok(_call(client, token, "send_order", yes))
    order = db.get(ProductOrder, sent["order"]["id"])
    order.created_at = order.created_at - timedelta(minutes=11)
    db.commit()
    again = _ok(_call(client, token, "send_order", yes))
    assert again["already_sent"] is True and again["applied"] is False
    assert again["order"]["id"] == sent["order"]["id"]
    assert _count(db, me) == 1


def test_no_cancel_token_for_a_closed_order(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    order = stored_order(db, _shop(db), status="declined", user_id=me.id)
    text = _error(_call(client, token, "cancel_my_order", {"order_id": str(order.id)}))
    assert "cannot be cancelled" in text


def test_no_accept_token_without_a_proposal(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    order = stored_order(db, _shop(db), user_id=me.id)
    text = _error(
        _call(client, token, "accept_order_change", {"order_id": str(order.id)})
    )
    assert "not proposed" in text


def test_her_order_has_hebrew_status_agorot_and_the_day_hour(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    shop = _shop(db)
    order = stored_order(db, shop, user_id=me.id, time_coordinated=True)
    order.handover_start = order.slot_start + timedelta(hours=2)
    order.handover_end = order.slot_start + timedelta(hours=3)
    db.commit()
    body = _ok(_call(client, token, "get_my_order", {"order_id": str(order.id)}))
    assert body["status_he"] == "מחכה לאישור בית העסק"
    assert body["total_agorot"] == 5600
    assert body["time_coordinated"] is True
    assert body["agreed_start"] is not None
    assert "prepay_link" in body and "prepay_timing" in body


def test_status_words_are_her_orders_page(client, db):
    page = json.loads(HE_JSON.read_text(encoding="utf-8"))["my_orders"]["status"]
    # MEH-4467: not a status: the word for a handed order that goes by parcel.
    assert page.pop("parcel_left") == PARCEL_LEFT_TEXT
    assert mcp_customer_orders.STATUS_HE == page


def test_the_menu_names_the_facts_sending_refuses_on(client, db, menu_flag_on):
    producer, challah = _menu_shop(db)
    challah.available_weekdays = 0b0000011  # Sunday and Monday
    db.commit()
    menu = _menu(client, "get_order_menu", {"slug": producer.slug})
    product = menu["products"][0]
    assert product["made_on_days"] == ["sunday", "monday"]
    assert product["contains_alcohol"] is False
    assert menu["day_orders"] is False
    assert menu["lead_time_hours"] == 0
    assert all(isinstance(s["alcohol_ok"], bool) for s in menu["slots"])


def test_no_accept_token_for_a_custom_request_with_no_price(client, db, on):
    """The confirm would refuse it (CUSTOM_NEEDS_PRICE_DETAIL), so the preview
    refuses first (MEH-4620 review)."""
    me = _buyer(db)
    token = _connect(client, me)
    order = stored_order(
        db,
        _shop(db),
        status="change_proposed",
        user_id=me.id,
        is_custom=True,
        guests=10,
    )
    text = _error(
        _call(client, token, "accept_order_change", {"order_id": str(order.id)})
    )
    assert "not set a price" in text
