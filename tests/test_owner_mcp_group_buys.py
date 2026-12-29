"""Owner MCP: list, open, cancel and hand over the business's group buys,
preview then confirm, through the dashboard's own group-buy paths (refs
MEH-2109; Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp»)."""

from datetime import timedelta
from unittest import mock

from app.models.models import GroupBuy, GroupBuyCommit
from app.utils.clock import utc_now
from conftest import make_producer, make_user
from _test_group_buys_api__common import _make_group_buy
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _setup(client, db, **gb):
    shop = Shop(db)
    shop.owner.email_verified = True
    group = _make_group_buy(db, shop.producer, **gb)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, group, tokens["access_token"]


def _row(db, group_id):
    db.expire_all()
    return db.get(GroupBuy, group_id)


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _join(db, group, n=1):
    for i in range(n):
        user = make_user(db, email=f"joiner{i}-{group.id.hex[:6]}@example.com")
        db.add(GroupBuyCommit(group_buy_id=group.id, user_id=user.id, quantity=2))
    db.commit()


def _new(**over):
    return {
        "title": "קבוצת רכישה שמן זית",
        "product_name": "שמן זית כתית",
        "unit": "ליטר",
        "price_per_unit_regular": 60,
        "price_per_unit_group": 48,
        "min_participants": 5,
        "pickup_note": "איסוף מהמשק בחדרה",
        "deadline": (utc_now() + timedelta(days=10)).isoformat(),
        **over,
    }


def test_list_shows_her_group_buys_with_ids_and_units(client, db):
    _, group, token = _setup(client, db)
    _join(db, group, 2)
    out = _ok(_call(client, token, "list_my_group_buys", {}))
    [only] = out["group_buys"]
    assert only["group_buy_id"] == str(group.id)
    assert only["price_per_unit_group"] == 90.0 and only["commits_count"] == 2
    assert only["units_total"] == 4
    assert only["url"].endswith(f"/group-buys/{group.id}")


def test_create_opens_it_only_after_the_confirm(client, db):
    shop, _, token = _setup(client, db)
    preview = _ok(_call(client, token, "create_group_buy", _new()))
    assert preview["before"] == {"running": 1}
    assert "cannot change" in preview["note"]
    assert db.query(GroupBuy).count() == 1
    out = _ok(_confirm(client, token, "create_group_buy", _new()))
    assert out["group_buy"]["status"] == "open"
    made = db.get(GroupBuy, out["group_buy"]["group_buy_id"])
    assert made.producer_id == shop.producer.id and made.title == "קבוצת רכישה שמן זית"


def test_a_group_price_not_below_the_regular_is_refused(client, db):
    _, _, token = _setup(client, db)
    args = _new(price_per_unit_group=60)
    message = _error(_call(client, token, "create_group_buy", args))
    assert "מחיר קבוצתי" in message
    assert db.query(GroupBuy).count() == 1


def test_create_needs_a_verified_email(client, db):
    shop, _, token = _setup(client, db)
    shop.owner.email_verified = False
    db.commit()
    message = _error(_call(client, token, "create_group_buy", _new()))
    assert "verified" in message


def test_cancel_emails_the_participants_after_the_confirm(client, db):
    _, group, token = _setup(client, db)
    _join(db, group, 2)
    args = {"group_buy_id": str(group.id), "status": "cancelled"}
    with mock.patch(
        "app.services.group_buy_writes.send_cancelled_notifications"
    ) as sent:
        preview = _ok(_call(client, token, "set_group_buy_status", args))
        assert "2 joined" in preview["action"]
        assert _row(db, group.id).status == "open"
        out = _ok(_confirm(client, token, "set_group_buy_status", args))
    assert out["group_buy"]["status"] == "cancelled"
    assert _row(db, group.id).status == "cancelled"
    assert len(sent.call_args.args[0]) == 2


def test_an_open_group_cannot_be_marked_handed_over(client, db):
    _, group, token = _setup(client, db)
    args = {"group_buy_id": str(group.id), "status": "fulfilled"}
    assert "cannot become fulfilled" in _error(
        _call(client, token, "set_group_buy_status", args)
    )


def test_a_join_after_the_preview_kills_the_token(client, db):
    _, group, token = _setup(client, db)
    args = {"group_buy_id": str(group.id), "status": "cancelled"}
    preview = _ok(_call(client, token, "set_group_buy_status", args))
    _join(db, group, 1)
    message = _error(
        _call(
            client,
            token,
            "set_group_buy_status",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert "changed" in message.lower()
    assert _row(db, group.id).status == "open"


def test_another_business_group_buy_is_unreachable(client, db):
    _, _, token = _setup(client, db)
    other = _make_group_buy(db, make_producer(db, name="משק אחר"))
    args = {"group_buy_id": str(other.id), "status": "cancelled"}
    assert "No group buy" in _error(_call(client, token, "set_group_buy_status", args))
    assert _row(db, other.id).status == "open"


# ------------------------------------------------ review findings (14/12/2026)


def test_cancel_needs_a_verified_email_like_the_dashboard(client, db):
    shop, group, token = _setup(client, db)
    shop.owner.email_verified = False
    db.commit()
    args = {"group_buy_id": str(group.id), "status": "cancelled"}
    assert "verified" in _error(_call(client, token, "set_group_buy_status", args))
    assert _row(db, group.id).status == "open"


def test_a_read_only_connection_cannot_open_or_cancel(client, db):
    from app.models.oauth import OAuthGrant

    shop, group, token = _setup(client, db)
    grant = db.query(OAuthGrant).filter_by(user_id=shop.owner.id).one()
    grant.scope = "business:read"
    db.commit()
    assert "business:write" in _error(_call(client, token, "create_group_buy", _new()))
    args = {"group_buy_id": str(group.id), "status": "cancelled"}
    assert "business:write" in _error(
        _call(client, token, "set_group_buy_status", args)
    )
    assert db.query(GroupBuy).count() == 1


def test_a_confirm_token_works_once(client, db):
    _, _, token = _setup(client, db)
    args = _new()
    preview = _ok(_call(client, token, "create_group_buy", args))
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    _ok(_call(client, token, "create_group_buy", confirm))
    assert "does not match" in _error(_call(client, token, "create_group_buy", confirm))
    assert db.query(GroupBuy).count() == 2


def test_a_closed_paid_tool_refuses_the_confirm(client, db, monkeypatch):
    from fastapi import HTTPException

    from app.services import capabilities

    def closed(_db, _pid, tool):
        assert tool == "group_buy"
        raise HTTPException(status_code=403, detail="הכלי סגור")

    _, _, token = _setup(client, db)
    args = _new()
    preview = _ok(_call(client, token, "create_group_buy", args))
    monkeypatch.setattr(capabilities, "require_paid_tool", closed)
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    assert "הכלי סגור" in _error(_call(client, token, "create_group_buy", confirm))
    assert "הכלי סגור" in _error(_call(client, token, "create_group_buy", args))
    assert db.query(GroupBuy).count() == 1


def test_every_try_counts_against_the_dashboard_limit(client, db, monkeypatch):
    """A refused confirm keeps its token, so each try is counted, as the
    dashboard route counts it (10/hour), or a client could replay it."""
    from fastapi import HTTPException

    from app.services import capabilities

    _, _, token = _setup(client, db)
    args = _new()
    preview = _ok(_call(client, token, "create_group_buy", args))

    def closed(*_a):  # after her preview: refused by the save every time
        raise HTTPException(status_code=403, detail="הכלי סגור")

    monkeypatch.setattr(capabilities, "require_paid_tool", closed)
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    for _ in range(10):
        assert "הכלי סגור" in _error(_call(client, token, "create_group_buy", confirm))
    assert "Too many tries" in _error(_call(client, token, "create_group_buy", confirm))
