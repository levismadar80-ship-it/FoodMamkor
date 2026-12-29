"""MEH-2109 step 3: the customer's order tools on /api/mcp/customer.

Behaviour over HTTP, as Claude calls them. The customer is always the
connection's account, never an argument. Every write is preview, then
confirm with the token the preview gave; nothing is sent, cancelled or
answered by a call without it. A retried confirm sends one order, not two.
"""

import uuid
from datetime import timedelta
from urllib.parse import parse_qs, urlsplit

import pytest

from app.config import settings
from app.models.oauth import OAuthGrant
from app.models.product_orders import ProductOrder
from app.services import mcp_confirm_token, oauth_server
from app.services import product_order_create as create_module
from app.utils.clock import utc_now
from tests._test_meh3263_order_route__common import (
    PHONE_STORED,
    Shop,
    slot_of,
    stored_order,
)
from tests.conftest import auth_header, make_user
from tests.test_owner_mcp_oauth import FORM, REDIRECT, _pkce, _register

ORDER_TOOLS = {
    "list_my_orders",
    "get_my_order",
    "send_order",
    "cancel_my_order",
    "accept_order_change",
}


@pytest.fixture
def on(monkeypatch):
    monkeypatch.setenv("MCP_CUSTOMER_ENABLED", "1")
    monkeypatch.setattr(settings, "product_orders_enabled", True, raising=False)


def _buyer(db, verified=True):
    user = make_user(db, email=f"b{uuid.uuid4().hex[:8]}@example.com")
    user.name = "דנה לוי"
    user.phone = "0501234567"
    user.phone_verified_at = utc_now() if verified else None
    db.commit()
    return user


def _connect(client, user, scope="orders:read orders:write"):
    client_id = _register(client).json()["client_id"]
    verifier, challenge = _pkce()
    resource = oauth_server.resource_url(oauth_server.CUSTOMER)
    r = client.post(
        "/oauth/authorize/approve",
        json={
            "response_type": "code",
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "state": "st",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "scope": scope,
            "resource": resource,
        },
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    code = parse_qs(urlsplit(r.json()["redirect_to"]).query)["code"][0]
    r = client.post(
        "/oauth/token",
        data={
            "grant_type": "authorization_code",
            "code": code,
            "client_id": client_id,
            "redirect_uri": REDIRECT,
            "code_verifier": verifier,
            "resource": resource,
        },
        headers=FORM,
    )
    assert r.status_code == 200, r.text
    return r.json()["access_token"]


def _call(client, token, name, arguments=None):
    return client.post(
        "/mcp/customer",
        json={
            "jsonrpc": "2.0",
            "id": 1,
            "method": "tools/call",
            "params": {"name": name, "arguments": arguments or {}},
        },
        headers={"authorization": f"Bearer {token}"},
    )


def _ok(response):
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["isError"] is False, result
    return result["structuredContent"]


def _error(response):
    assert response.status_code == 200, response.text
    result = response.json()["result"]
    assert result["isError"] is True, result
    return result["content"][0]["text"]


def _shop(db):
    shop = Shop(db)
    shop.producer.slug = f"bakery-{uuid.uuid4().hex[:6]}"
    db.commit()
    return shop


def _cart(client, shop, **over):
    args = {
        "slug": shop.producer.slug,
        "items": [{"product_id": str(shop.bread.id), "qty": 2}],
        "fulfilment": "pickup",
        "slot_start": slot_of(client, shop),
    }
    args.update(over)
    return args


def _count(db, user):
    db.expire_all()
    return db.query(ProductOrder).filter(ProductOrder.user_id == user.id).count()


# --- discovery ----------------------------------------------------------------


def test_the_order_tools_are_listed_and_writes_are_marked(client, db, on):
    token = _connect(client, _buyer(db))
    r = client.post(
        "/mcp/customer",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/list"},
        headers={"authorization": f"Bearer {token}"},
    )
    tools = {t["name"]: t for t in r.json()["result"]["tools"]}
    assert ORDER_TOOLS <= set(tools)
    for name in ("send_order", "cancel_my_order", "accept_order_change"):
        assert tools[name]["annotations"]["readOnlyHint"] is False
    for name in ("list_my_orders", "get_my_order"):
        assert tools[name]["annotations"]["readOnlyHint"] is True
    # The customer comes from the connection: no tool takes a user or phone.
    for name in ORDER_TOOLS:
        props = set(tools[name]["inputSchema"].get("properties", {}))
        assert not props & {"user_id", "phone", "customer_name"}, name


# --- reading ------------------------------------------------------------------


def test_list_shows_only_her_orders_and_no_phone(client, db, on):
    me, other = _buyer(db), _buyer(db)
    shop = _shop(db)
    mine = stored_order(db, shop, user_id=me.id)
    stored_order(db, shop, user_id=other.id, customer_phone="972529876543")
    body = _ok(_call(client, _connect(client, me), "list_my_orders"))
    assert [o["id"] for o in body["orders"]] == [str(mine.id)]
    assert PHONE_STORED not in str(body)
    assert body["orders"][0]["business"] == shop.producer.name


def test_get_order_of_someone_else_is_not_found(client, db, on):
    me, other = _buyer(db), _buyer(db)
    theirs = stored_order(db, _shop(db), user_id=other.id)
    token = _connect(client, me)
    assert "No order" in _error(
        _call(client, token, "get_my_order", {"order_id": str(theirs.id)})
    )


# --- sending ------------------------------------------------------------------


def test_preview_sends_nothing_and_confirm_sends_one_order(client, db, on):
    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    assert preview["preview"] is True and preview["applied"] is False
    assert preview["total_ils"] == 56
    assert preview["customer_name"] == "דנה לוי"
    # The app is not given the seller's number, so it says where she reads it.
    assert "פרטי המוכר" in preview["next_step"]
    assert "business_id_number" not in str(preview)
    assert _count(db, me) == 0

    confirmed = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    sent = _ok(_call(client, token, "send_order", confirmed))
    assert sent["applied"] is True
    assert sent["order"]["status"] in ("pending", "confirmed")
    db.expire_all()
    order = db.query(ProductOrder).filter(ProductOrder.user_id == me.id).one()
    assert order.via_app == "Claude"
    assert order.source == "site"
    assert order.customer_phone == PHONE_STORED

    # The app retries after a lost answer: still one order, the same one.
    again = _ok(_call(client, token, "send_order", confirmed))
    assert again["order"]["id"] == sent["order"]["id"]
    assert _count(db, me) == 1


def test_a_token_does_not_cover_another_cart(client, db, on):
    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    bigger = {
        **cart,
        "items": [{"product_id": str(shop.bread.id), "qty": 5}],
        "confirm": True,
        "confirm_token": preview["confirm_token"],
    }
    assert "does not match" in _error(_call(client, token, "send_order", bigger))
    assert _count(db, me) == 0


def test_confirm_without_a_token_is_refused(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    cart = {**_cart(client, _shop(db)), "confirm": True}
    assert "does not match" in _error(_call(client, token, "send_order", cart))
    assert _count(db, me) == 0


def test_an_unverified_phone_is_sent_to_the_site(client, db, on):
    me = _buyer(db, verified=False)
    token = _connect(client, me)
    text = _error(_call(client, token, "send_order", _cart(client, _shop(db))))
    assert "verified phone" in text


def test_a_read_only_connection_cannot_send(client, db, on):
    me = _buyer(db)
    token = _connect(client, me, scope="orders:read")
    text = _error(_call(client, token, "send_order", _cart(client, _shop(db))))
    assert "orders:write" in text


# --- cancel and answer a change -----------------------------------------------


def test_cancel_previews_then_cancels(client, db, on):
    me = _buyer(db)
    order = stored_order(db, _shop(db), user_id=me.id)
    token = _connect(client, me)
    args = {"order_id": str(order.id)}
    preview = _ok(_call(client, token, "cancel_my_order", args))
    db.expire_all()
    assert db.get(ProductOrder, order.id).status == "pending"
    done = _ok(
        _call(
            client,
            token,
            "cancel_my_order",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["order"]["status"] == "cancelled"


def test_accept_a_proposed_change(client, db, on):
    me = _buyer(db)
    later = utc_now() + timedelta(days=2)
    order = stored_order(
        db,
        _shop(db),
        status="change_proposed",
        user_id=me.id,
        proposed_slot_start=later,
        proposed_slot_end=later + timedelta(hours=1),
        proposal_note="אין חלות ביום הזה",
    )
    token = _connect(client, me)
    args = {"order_id": str(order.id)}
    preview = _ok(_call(client, token, "accept_order_change", args))
    assert preview["order"]["proposal"]["note"] == "אין חלות ביום הזה"
    done = _ok(
        _call(
            client,
            token,
            "accept_order_change",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["order"]["status"] == "confirmed"


def test_cancel_someone_elses_order_is_not_found(client, db, on):
    me, other = _buyer(db), _buyer(db)
    theirs = stored_order(db, _shop(db), user_id=other.id)
    token = _connect(client, me)
    assert "No order" in _error(
        _call(client, token, "cancel_my_order", {"order_id": str(theirs.id)})
    )


# --- what a token does not cover (review of 08/12) ----------------------------


def test_a_token_from_another_connection_is_refused(client, db, on):
    # One connection per account and app, so the other one is another account.
    me, other = _buyer(db), _buyer(db)
    shop = _shop(db)
    first, second = _connect(client, me), _connect(client, other)
    cart = _cart(client, shop)
    preview = _ok(_call(client, first, "send_order", cart))
    reused = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "does not match" in _error(_call(client, second, "send_order", reused))
    assert _count(db, me) == 0 and _count(db, other) == 0


def test_an_expired_token_is_refused(client, db, on, monkeypatch):
    me = _buyer(db)
    token = _connect(client, me)
    cart = _cart(client, _shop(db))
    preview = _ok(_call(client, token, "send_order", cart))
    later = mcp_confirm_token.time.time() + mcp_confirm_token.CONFIRM_TTL + 1
    monkeypatch.setattr(mcp_confirm_token.time, "time", lambda: later)
    late = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "does not match" in _error(_call(client, token, "send_order", late))
    assert _count(db, me) == 0


def test_a_price_change_after_the_preview_makes_it_stale(client, db, on):
    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    shop.bread.price_min = shop.bread.price_max = 280
    db.commit()
    yes = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "does not match" in _error(_call(client, token, "send_order", yes))
    assert _count(db, me) == 0


def test_a_price_change_after_the_requote_still_refuses_the_order(
    client, db, on, monkeypatch
):
    """The confirm re-quotes, then sends: a price the business changes in
    between is caught by create_order under its locks (agreed), so no order
    goes out at a price she was not shown."""
    from app.services import mcp_customer_orders

    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    real_quote = mcp_customer_orders._quote

    def quote_then_price_moves(ctx, cart_):
        quote = real_quote(ctx, cart_)
        shop.bread.price_min = shop.bread.price_max = 280
        db.commit()
        return quote

    monkeypatch.setattr(mcp_customer_orders, "_quote", quote_then_price_moves)
    yes = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert create_module.PRICE_MOVED_DETAIL["message"] in _error(
        _call(client, token, "send_order", yes)
    )
    assert _count(db, me) == 0


def test_a_retry_after_the_price_changed_says_already_sent(client, db, on):
    """Review 27/12: the order went out, its answer was lost, then the price
    changed. The retry used to say «does not match», and the assistant would
    send it again."""
    me = _buyer(db)
    shop = _shop(db)
    token = _connect(client, me)
    cart = _cart(client, shop)
    preview = _ok(_call(client, token, "send_order", cart))
    yes = {**cart, "confirm": True, "confirm_token": preview["confirm_token"]}
    sent = _ok(_call(client, token, "send_order", yes))
    shop.bread.price_min = shop.bread.price_max = 280
    db.commit()
    again = _ok(_call(client, token, "send_order", yes))
    assert again["already_sent"] is True
    assert again["order"]["id"] == sent["order"]["id"]
    assert _count(db, me) == 1


def test_a_cancel_token_dies_when_the_order_changes(client, db, on):
    me = _buyer(db)
    order = stored_order(db, _shop(db), user_id=me.id)
    token = _connect(client, me)
    args = {"order_id": str(order.id)}
    preview = _ok(_call(client, token, "cancel_my_order", args))
    order.status = "confirmed"
    db.commit()
    yes = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "does not match" in _error(_call(client, token, "cancel_my_order", yes))
    db.expire_all()
    assert db.get(ProductOrder, order.id).status == "confirmed"


def test_an_owner_token_is_refused_here(client, db, on):
    me = _buyer(db)
    order = stored_order(db, _shop(db), user_id=me.id)
    token = _connect(client, me)
    args = {"order_id": str(order.id)}
    # A token minted for the same grant and subject under the owner's purpose.
    grant = db.query(OAuthGrant).filter(OAuthGrant.user_id == me.id).one()
    db.refresh(order)
    forged = mcp_confirm_token.issue(
        b"mcp-owner-confirm:",
        grant.id,
        ["cancel", str(order.id), str(order.status), order.updated_at.isoformat()],
    )
    yes = {**args, "confirm": True, "confirm_token": forged}
    assert "does not match" in _error(_call(client, token, "cancel_my_order", yes))


def test_a_nul_in_a_note_is_refused_before_anything_is_written(client, db, on):
    me = _buyer(db)
    token = _connect(client, me)
    cart = _cart(client, _shop(db), note="a\x00b")
    assert "cannot be stored" in _error(_call(client, token, "send_order", cart))


def test_past_the_codeless_cap_she_is_sent_to_the_site(client, db, on, monkeypatch):
    me = _buyer(db)
    token = _connect(client, me)
    monkeypatch.setattr(create_module, "_codeless_orders_left", lambda db, p: False)
    cart = _cart(client, _shop(db))
    # MEH-4620: the preview runs the same check, so she is told before her yes.
    assert "phone code" in _error(_call(client, token, "send_order", cart))
    assert _count(db, me) == 0


def test_she_can_cancel_a_guest_order_on_her_verified_phone(client, db, on):
    me = _buyer(db)
    shop = _shop(db)
    guest = stored_order(db, shop)  # no account, her phone, before she verified
    guest.created_at = utc_now() - timedelta(days=1)
    me.phone_verified_at = utc_now()
    db.commit()
    token = _connect(client, me)
    args = {"order_id": str(guest.id)}
    preview = _ok(_call(client, token, "cancel_my_order", args))
    yes = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert _ok(_call(client, token, "cancel_my_order", yes))["order"]["status"] == (
        "cancelled"
    )


def test_send_order_takes_a_dishs_add_ons():
    # MEH-4467 (handover bug 11): quote_order took option_ids and send_order
    # refused them, so a dish with a required add-on could not be sent.
    from app.services import mcp_customer_orders as tools

    product, opt = uuid.uuid4(), uuid.uuid4()
    line = tools._cart_line(
        {"product_id": str(product), "qty": 1, "option_ids": [str(opt), str(opt)]}
    )
    assert line["option_ids"] == [str(opt), str(opt)]
    schema = next(t for t in tools.ORDER_TOOLS if t["name"] == "send_order")
    item = schema["inputSchema"]["properties"]["items"]["items"]
    assert "option_ids" in item["properties"]
