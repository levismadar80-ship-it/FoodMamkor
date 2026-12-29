"""refs MEH-2109: a customer's name and words reach an AI app only when the
owner switched «customer details» on for that app.

Discrimination: drop `guarded` from the handler table → the default case goes
red; read the switch once per token instead of per call → the off case goes
red; let the app ask for it (a scope, a tool) → the last case goes red.
"""

import json
from datetime import timedelta
from pathlib import Path

import pytest
from app.models.oauth import OAuthGrant
from app.services import mcp_customer_details
from app.services.mcp_owner_tools import OWNER_SERVER
from app.utils.clock import utc_now
from sqlalchemy.exc import IntegrityError

from _test_meh3263_order_route__common import Shop, stored_order
from test_meh2109_owner_mcp_order_status import BREAD, _line
from test_meh2109_owner_mcp_product_setup import setup  # noqa: F401
from test_owner_mcp_oauth import (
    _authorize_params,
    _code,
    _exchange,
    _pkce,
    _register,
)
from test_owner_mcp_orders import _call, _error, _ok, flag_on  # noqa: F401
from tests.conftest import auth_header, make_user

ROOT = Path(__file__).resolve().parents[1]
ORDER = {
    "customer_name": "דנה לוי",
    "note": "אלרגית לאגוזים",
    "owner_note": "לקוחה של סבתא",
}


@pytest.fixture
def s(setup, client, monkeypatch):  # noqa: F811
    setup.client = client
    monkeypatch.setattr(
        "app.services.mcp_owner_customers.CUSTOMER_LIST_FROM",
        utc_now() - timedelta(days=100),
    )
    return setup


def _row(s):
    rows = s.client.get("/oauth/connections", headers=auth_header(s.shop.owner))
    [row] = rows.json()
    return row


def _switch(s, on, user=None):
    return s.client.patch(
        f"/oauth/connections/{_row(s)['id']}",
        json={"customer_details": on},
        headers=auth_header(user or s.shop.owner),
    )


def _order_with_a_line(s):
    line = _line(s.shop.bread, BREAD)
    line.note = "בלי שומשום"
    return _order(s, items=[line])


def _order(s, **over):
    return stored_order(s.db, s.shop, **{**ORDER, **over})


def test_hidden_by_default_and_the_answer_says_where_the_switch_is(s):
    order = _order_with_a_line(s)
    assert _row(s)["customer_details"] is False
    listed = _ok(s.call("list_orders", {}))
    detail = _ok(s.call("get_order", {"order_id": str(order.id)}))
    preview = _ok(s.call("confirm_order", {"order_id": str(order.id)}))
    for answer in (listed, detail, preview):
        for told in ("דנה", "אגוזים", "סבתא", "שומשום"):
            assert told not in str(answer)
    assert detail["customer_name"] == mcp_customer_details.switched_off_text()
    assert "settings?tab=security" in detail["customer_name"]


def test_a_gift_order_hides_who_gets_it_and_the_greeting(s):
    gift = {"gift_recipient_name": "נועם כץ", "gift_message": "מזל טוב לסבא"}
    order = _order(s, **gift, gift_recipient_phone="972520000009")
    args = {"order_id": str(order.id)}
    off = str(_ok(s.call("get_order", args))) + str(_ok(s.call("list_orders", {})))
    assert "נועם" not in off and "מזל טוב" not in off
    _switch(s, True)
    seen = _ok(s.call("get_order", args))
    assert {key: seen[key] for key in gift} == gift
    assert "0000009" not in str(seen)


def test_the_punch_gift_preview_hides_the_name(s):
    args = {"order_id": str(_order(s, status="handed", handed_at=utc_now()).id)}
    assert "דנה" not in str(_ok(s.call("mark_punch_gift", args)))
    _switch(s, True)
    preview = _ok(s.call("mark_punch_gift", args))
    assert preview["customer_name"] == "דנה לוי"


def test_on_shows_name_and_words_but_never_her_own_note(s):
    order = _order_with_a_line(s)
    assert _switch(s, True).status_code == 204
    detail = _ok(s.call("get_order", {"order_id": str(order.id)}))
    assert detail["customer_name"] == "דנה לוי"
    assert detail["customer_note"] == "אלרגית לאגוזים"
    assert detail["items"][0]["note"] == "בלי שומשום"
    assert "סבתא" not in str(detail)
    # Off works on the very next call, with the same token.
    assert _switch(s, False).status_code == 204
    assert "דנה" not in str(_ok(s.call("get_order", {"order_id": str(order.id)})))


def test_the_list_has_names_counts_and_days_only(s):
    now = utc_now()
    for days in (90, 70):
        _order(s, customer_phone="972520000001", created_at=now - timedelta(days=days))
    _order(
        s,
        customer_phone="972520000002",
        customer_name="רון",
        created_at=now - timedelta(days=2),
    )
    _order(
        s,
        customer_phone="972520000003",
        customer_name="ישנה",
        created_at=now - timedelta(days=101),
    )
    stored_order(s.db, Shop(s.db), customer_name="של אחרת")
    refused = _error(s.call("list_my_customers", {}))
    assert "settings?tab=security" in refused and "דנה" not in refused
    assert "switch it on" in _ok(s.call("get_customer_numbers", {}))["names"]
    _switch(s, True)
    out = _ok(s.call("list_my_customers", {}))
    assert [(c["name"], c["orders"]) for c in out["customers"]] == [
        ("רון", 1),
        ("דנה לוי", 2),
    ]
    assert out["total"] == 2 and out["next_offset"] is None
    assert set(out["customers"][0]) == {"name", "orders", "last_order_date"}
    assert "97252" not in str(out) and "אגוזים" not in str(out)
    quiet = _ok(s.call("list_my_customers", {"quiet_days": 60}))
    assert [c["name"] for c in quiet["customers"]] == ["דנה לוי"]
    assert (
        _ok(s.call("list_my_customers", {"offset": 1}))["customers"][0]["orders"] == 2
    )


def _connect_with(s, **extra):
    client_id = _register(s.client).json()["client_id"]
    verifier, challenge = _pkce()
    code = _code(s.client, s.shop.owner, client_id, challenge, **extra)
    return _exchange(s.client, client_id, code, verifier).json()["access_token"]


def test_the_tick_on_the_consent_page_decides_for_a_new_connection(s):
    order = _order(s)
    args = {"order_id": str(order.id)}
    token = _connect_with(s, customer_details=True)
    assert "דנה" in str(_ok(_call(s.client, token, "get_order", args)))
    token = _connect_with(s)
    assert "דנה" not in str(_ok(_call(s.client, token, "get_order", args)))
    body = _authorize_params(client_id="x", challenge="y", customer_details="yes")
    refused = s.client.post(
        "/oauth/authorize/approve", json=body, headers=auth_header(s.shop.owner)
    )
    assert refused.status_code == 422


def test_only_the_owner_switches_and_only_an_owner_connection(s, db):
    other = make_user(db, email="else@example.com")
    admin = make_user(db, email="adm@example.com", role="admin")
    db.commit()
    assert _switch(s, True, other).status_code == 404
    assert _switch(s, True, admin).status_code == 404
    assert _row(s)["customer_details"] is False
    db.add(
        OAuthGrant(
            user_id=other.id,
            audience="customer",
            client_id="c",
            client_name="Claude",
            scope="orders:read",
            redirect_uri="https://claude.ai/cb",
            customer_details_since=utc_now(),
        )
    )
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_a_street_typed_as_the_town_stays_in_the_dashboard(s):
    _switch(s, True)
    typed = _order(s, delivery_city="הרצל 5 תל אביב")
    known = _order(s, delivery_city="חיפה")
    first = _ok(s.call("get_order", {"order_id": str(typed.id)}))
    assert "הרצל" not in str(first) and "dashboard" in first["delivery_city"]
    again = _ok(s.call("get_order", {"order_id": str(known.id)}))
    assert again["delivery_city"] == "חיפה"


def test_the_reason_is_given_once_in_an_answer(s):
    for _ in range(3):
        _order(s)
    listed = str(_ok(s.call("list_orders", {})))
    assert listed.count("settings?tab=security") == 1
    assert "דנה" not in listed


def test_the_privacy_policy_names_the_day_the_list_starts():
    """Customers are told «from this day on»: the code may not start earlier."""
    day = mcp_customer_details.CUSTOMER_LIST_FROM
    for lang, said in (
        ("he", f"מ-{day.day} בינואר {day.year}"),
        ("en", f"from {day.day} January {day.year}"),
    ):
        path = ROOT / "frontend" / "messages" / f"{lang}.json"
        items = json.loads(path.read_text(encoding="utf8"))["privacy"]["sections"]
        assert said in items["data"]["items"]["ai_connect"]["value"]


def test_the_app_itself_cannot_ask_for_it_or_switch_it(s):
    tools = {t["name"]: str(t["inputSchema"]) for t in OWNER_SERVER.tools}
    assert not [n for n, schema in tools.items() if "customer_details" in schema]
    refused = s.client.patch(
        f"/oauth/connections/{_row(s)['id']}",
        json={"customer_details": True},
        headers={"authorization": f"Bearer {s.token}"},
    )
    assert refused.status_code == 401
