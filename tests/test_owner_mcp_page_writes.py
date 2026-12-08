"""Owner MCP page write tools (services/mcp_owner_page_writes.py, refs MEH-2109).

Every write is preview, then confirm with a token bound to the arguments and
to the values they replace; the save is the dashboard's own; nothing outside
the tool's fields can be written; another business's product is unreachable.
"""

from datetime import timedelta

import pytest

from app.models import Producer, Product
from app.services import approved_edit_moderation, mcp_owner_page_writes
from app.utils.clock import israel_today
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401


@pytest.fixture(autouse=True)
def _no_ai_review(monkeypatch):
    """The AI content check is the dashboard's, tested on its own; here it
    only has to be called (see test_product_change_runs_the_dashboard_ai_check)."""
    monkeypatch.setattr(approved_edit_moderation, "check_product", lambda *a, **k: None)


def _token(client, db):
    shop = Shop(db)
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _confirm(client, token, tool, args):
    preview = _ok(_call(client, token, tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        tool,
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def _producer(db, shop):
    db.expire_all()
    return db.get(Producer, shop.producer.id)


# ---------------------------------------------------------------- page details


def test_delivery_fee_previews_then_saves_only_with_the_token(client, db):
    shop, token = _token(client, db)
    args = {"delivery_fee_ils": 25}
    preview = _ok(_call(client, token, "update_page_details", args))
    assert preview["before"] == {"delivery_fee_ils": None}
    assert preview["after"] == {"delivery_fee_ils": 25}
    assert _producer(db, shop).delivery_fee is None
    assert "preview" in _error(
        _call(client, token, "update_page_details", {**args, "confirm": True})
    )
    assert _producer(db, shop).delivery_fee is None
    done = _ok(
        _call(
            client,
            token,
            "update_page_details",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["applied"] is True
    assert _producer(db, shop).delivery_fee == 25


def test_a_token_does_not_carry_to_other_arguments(client, db):
    shop, token = _token(client, db)
    preview = _ok(_call(client, token, "update_page_details", {"delivery_fee_ils": 25}))
    _error(
        _call(
            client,
            token,
            "update_page_details",
            {
                "delivery_fee_ils": 250,
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    assert _producer(db, shop).delivery_fee is None


def test_a_token_dies_when_the_value_changed_after_the_preview(client, db):
    shop, token = _token(client, db)
    preview = _ok(_call(client, token, "update_page_details", {"delivery_fee_ils": 25}))
    shop.producer.delivery_fee = 10  # she changed it in the dashboard meanwhile
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_page_details",
            {
                "delivery_fee_ils": 25,
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    assert _producer(db, shop).delivery_fee == 10


def test_order_hours_and_special_dates_save_in_the_dashboard_shape(client, db):
    shop, token = _token(client, db)
    day = (israel_today() + timedelta(days=5)).isoformat()
    args = {
        "order_window": {"friday": [{"open": "07:00", "close": "12:00"}]},
        "special_hours": [{"date": day, "ranges": [], "note": "סגור לחג"}],
    }
    _ok(_confirm(client, token, "update_page_details", args))
    p = _producer(db, shop)
    assert p.order_window == {"friday": [{"open": "07:00", "close": "12:00"}]}
    assert p.special_hours == {day: {"ranges": [], "note": "סגור לחג"}}


def test_invalid_hours_are_refused_at_the_preview(client, db):
    _, token = _token(client, db)
    message = _error(
        _call(
            client,
            token,
            "update_page_details",
            {"order_window": {"sunday": [{"open": "14:00", "close": "09:00"}]}},
        )
    )
    assert "order_window" in message


def test_payment_saves_and_clear_removes_a_value(client, db):
    shop, token = _token(client, db)
    shop.producer.free_delivery_above = 300
    db.commit()
    args = {
        "payment": {"methods": ["cash", "bit"], "timing": "on_pickup"},
        "clear": ["free_delivery_above_ils"],
    }
    _ok(_confirm(client, token, "update_page_details", args))
    p = _producer(db, shop)
    assert p.payment_info["methods"] == ["bit", "cash"]
    assert p.free_delivery_above is None


def test_page_tool_cannot_write_a_field_outside_its_list(client, db):
    shop, token = _token(client, db)
    for extra in ({"phone": "0501234567"}, {"name": "שם אחר"}, {"producer_id": 1}):
        _error(
            _call(
                client, token, "update_page_details", {"delivery_fee_ils": 5, **extra}
            )
        )
    assert _producer(db, shop).delivery_fee is None


def test_page_write_needs_the_write_scope(client, db):
    shop, token = _token(client, db)
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter_by(user_id=shop.owner.id).one()
    grant.scope = "business:read"
    db.commit()
    assert "business:write" in _error(
        _call(client, token, "update_page_details", {"delivery_fee_ils": 5})
    )


# ---------------------------------------------------------------- availability


def test_vacation_needs_a_future_return_date_and_saves(client, db):
    shop, token = _token(client, db)
    assert "vacation_until" in _error(
        _call(client, token, "set_availability", {"state": "on_vacation"})
    )
    back = (israel_today() + timedelta(days=7)).isoformat()
    done = _ok(
        _confirm(
            client,
            token,
            "set_availability",
            {"state": "on_vacation", "vacation_until": back},
        )
    )
    assert done["availability"] == {"state": "on_vacation", "vacation_until": back}
    p = _producer(db, shop)
    assert p.availability_state == "on_vacation"
    assert p.vacation_until.isoformat() == back


def test_a_past_return_date_is_refused_on_confirm_and_nothing_changes(client, db):
    shop, token = _token(client, db)
    past = (israel_today() - timedelta(days=1)).isoformat()
    message = _error(
        _confirm(
            client,
            token,
            "set_availability",
            {"state": "on_vacation", "vacation_until": past},
        )
    )
    assert "עתידי" in message
    assert _producer(db, shop).availability_state == "accepting_orders"


# ---------------------------------------------------------------- products


def test_price_and_allergen_change_previews_then_saves(client, db):
    shop, token = _token(client, db)
    args = {
        "product_id": str(shop.bread.id),
        "price_min_ils": 32,
        "allergens": ["gluten"],
        "storage_info": "יומיים בטמפרטורת החדר",
    }
    preview = _ok(_call(client, token, "update_product", args))
    assert preview["before"]["price_min_ils"] == "28"
    assert preview["after"]["price_min_ils"] == "32"
    db.expire_all()
    assert db.get(Product, shop.bread.id).price_min == 28
    done = _ok(
        _call(
            client,
            token,
            "update_product",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["product"]["price_min_ils"] == "32"
    db.expire_all()
    bread = db.get(Product, shop.bread.id)
    assert bread.price_min == 32
    assert bread.allergens == ["gluten"]
    assert bread.storage_info == "יומיים בטמפרטורת החדר"


def test_out_of_stock_needs_ordering_open(client, db):
    shop, token = _token(client, db)
    assert "ordering" in _error(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "in_stock": False},
        )
    )


def test_out_of_stock_toggle_saves(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db)
    _ok(
        _confirm(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "in_stock": False},
        )
    )
    db.expire_all()
    assert db.get(Product, shop.bread.id).in_stock is False


def test_another_business_product_is_not_found(client, db):
    _, token = _token(client, db)
    other = Shop(db)
    assert "No product" in _error(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(other.bread.id), "price_min_ils": 1},
        )
    )
    db.expire_all()
    assert db.get(Product, other.bread.id).price_min == 28


def test_a_draft_product_is_not_reachable(client, db):
    shop, token = _token(client, db)
    draft = Product(producer_id=shop.producer.id, name="טיוטה", is_draft=True)
    db.add(draft)
    db.commit()
    assert "No product" in _error(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(draft.id), "in_stock": False},
        )
    )


def test_product_tool_cannot_set_a_photo(client, db):
    shop, token = _token(client, db)
    _error(
        _call(
            client,
            token,
            "update_product",
            {
                "product_id": str(shop.bread.id),
                "image_url": "https://evil.example/x.jpg",
            },
        )
    )
    db.expire_all()
    assert db.get(Product, shop.bread.id).image_url is None


def test_product_change_runs_the_dashboard_ai_check(client, db, monkeypatch):
    shop, token = _token(client, db)
    seen = []
    monkeypatch.setattr(
        approved_edit_moderation,
        "check_product",
        lambda bg, producer, product, payload, test_cause: seen.append(payload),
    )
    _ok(
        _confirm(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "description": "חלה מקמח מלא"},
        )
    )
    assert seen == [{"description": "חלה מקמח מלא"}]


def test_create_product_previews_then_adds_once(client, db):
    shop, token = _token(client, db)
    before = db.query(Product).filter_by(producer_id=shop.producer.id).count()
    args = {"name": "עוגיות שקדים", "price_min_ils": 40, "price_unit": "kg"}
    preview = _ok(_call(client, token, "create_product", args))
    assert db.query(Product).filter_by(producer_id=shop.producer.id).count() == before
    confirm = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    done = _ok(_call(client, token, "create_product", confirm))
    assert done["product"]["name"] == "עוגיות שקדים"
    # The same token again: the count moved, so it no longer matches.
    assert "does not match" in _error(_call(client, token, "create_product", confirm))
    assert (
        db.query(Product).filter_by(producer_id=shop.producer.id).count() == before + 1
    )


def test_write_budget_stops_an_app_and_changes_nothing(client, db, monkeypatch):
    shop, token = _token(client, db)
    monkeypatch.setattr(mcp_owner_page_writes, "_budget_ok", lambda _pid: False)
    assert "Too many" in _error(
        _confirm(client, token, "update_page_details", {"delivery_fee_ils": 5})
    )
    assert _producer(db, shop).delivery_fee is None
