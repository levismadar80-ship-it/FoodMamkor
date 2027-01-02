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


def test_vacation_without_a_date_is_temporarily_closed(client, db):
    """MEH-4571: no return date = «סגור זמנית», saved like any pause."""
    shop, token = _token(client, db)
    done = _ok(_confirm(client, token, "set_availability", {"state": "on_vacation"}))
    assert done["availability"] == {"state": "on_vacation", "vacation_until": None}
    p = _producer(db, shop)
    assert p.availability_state == "on_vacation"
    assert p.vacation_until is None


def test_vacation_with_a_future_return_date_saves(client, db):
    shop, token = _token(client, db)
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


def test_a_past_return_date_is_refused_at_the_preview(client, db):
    """The save's own check runs at the preview: the owner never approves
    what the save would refuse."""
    shop, token = _token(client, db)
    past = (israel_today() - timedelta(days=1)).isoformat()
    message = _error(
        _call(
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


def test_the_season_dates_are_read_set_and_cleared(client, db):
    shop, token = _token(client, db)
    pid = str(shop.bread.id)
    dates = {"sold_from": "2027-01-10", "sold_until": "2027-01-20"}
    saved = _ok(_confirm(client, token, "update_product", {"product_id": pid, **dates}))
    assert {k: saved["product"][k] for k in dates} == dates
    # One end alone is checked against the other one stored on the row.
    _error(
        _call(
            client,
            token,
            "update_product",
            {"product_id": pid, "sold_until": "2027-01-09"},
        )
    )
    cleared = {"product_id": pid, "clear": ["sold_from", "sold_until"]}
    _ok(_confirm(client, token, "update_product", cleared))
    listed = _ok(_call(client, token, "list_my_products", {}))["products"]
    row = next(p for p in listed if p["id"] == pid)
    assert not row.get("sold_from") and not row.get("sold_until")


def test_out_of_stock_on_a_synced_product_is_kept_by_the_next_sync(client, db, flag_on):  # noqa: F811
    # ADR-044 §4 «owner edits win»: the lock the sync reads is recorded here too.
    from app.models.catalog_sync import CatalogConnection
    from app.utils.clock import utc_now

    shop, token = _token(client, db)
    conn = CatalogConnection(
        producer_id=shop.producer.id,
        kind="sheet",
        source_url="https://docs.google.com/spreadsheets/d/x",
        source_key="x",
        status="active",
        consent_at=utc_now(),
    )
    db.add(conn)
    db.flush()
    bread = db.get(Product, shop.bread.id)
    bread.connection_id, bread.external_id = conn.id, "s1"
    db.commit()
    args = {"product_id": str(bread.id), "in_stock": False}
    _ok(_confirm(client, token, "update_product", args))
    db.expire_all()
    assert "in_stock" in db.get(Product, bread.id).owner_edited_fields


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


# ---------------------------------------------------------------- tokens


def _confirm_args(preview, args):
    return {**args, "confirm": True, "confirm_token": preview["confirm_token"]}


def test_a_spent_token_is_refused_even_after_the_value_went_back(client, db):
    """ABA: confirm, put the value back, replay the same token."""
    shop, token = _token(client, db)
    args = {"delivery_fee_ils": 25}
    preview = _ok(_call(client, token, "update_page_details", args))
    _ok(_call(client, token, "update_page_details", _confirm_args(preview, args)))
    db.query(Producer).filter_by(id=shop.producer.id).update({"delivery_fee": None})
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "update_page_details", _confirm_args(preview, args))
    )
    assert _producer(db, shop).delivery_fee is None


def test_a_spent_create_token_adds_no_second_product_after_a_delete(client, db):
    shop, token = _token(client, db)
    args = {"name": "ריבת תות"}
    preview = _ok(_call(client, token, "create_product", args))
    made = _ok(_call(client, token, "create_product", _confirm_args(preview, args)))
    db.query(Product).filter_by(id=made["product"]["id"]).delete()
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "create_product", _confirm_args(preview, args))
    )
    assert db.query(Product).filter_by(name="ריבת תות").count() == 0


def test_a_spent_availability_token_cannot_be_replayed(client, db):
    _, token = _token(client, db)
    args = {"state": "accepting_orders"}
    preview = _ok(_call(client, token, "set_availability", args))
    _ok(_call(client, token, "set_availability", _confirm_args(preview, args)))
    assert "does not match" in _error(
        _call(client, token, "set_availability", _confirm_args(preview, args))
    )


def test_a_product_token_does_not_carry_to_another_product(client, db):
    shop, token = _token(client, db)
    preview = _ok(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "description": "חלה"},
        )
    )
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_product",
            _confirm_args(
                preview, {"product_id": str(shop.cheese.id), "description": "חלה"}
            ),
        )
    )
    db.expire_all()
    assert db.get(Product, shop.cheese.id).description is None


def test_a_token_does_not_carry_to_another_tool(client, db):
    shop, token = _token(client, db)
    before = db.query(Product).filter(Product.producer_id == shop.producer.id).count()
    preview = _ok(_call(client, token, "update_page_details", {"delivery_fee_ils": 5}))
    message = _error(
        _call(
            client,
            token,
            "create_product",
            {"name": "x", "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert "does not match" in message
    db.expire_all()
    assert (
        db.query(Product).filter(Product.producer_id == shop.producer.id).count()
        == before
    )


def test_a_product_token_dies_when_the_product_changed(client, db):
    shop, token = _token(client, db)
    args = {"product_id": str(shop.bread.id), "price_min_ils": 30}
    preview = _ok(_call(client, token, "update_product", args))
    shop.bread.price_min = 29
    shop.bread.price_max = 29
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "update_product", _confirm_args(preview, args))
    )


def test_a_token_dies_when_another_field_of_the_page_was_saved(client, db):
    """producers.updated_at is bound: any save of the row ends the preview."""
    shop, token = _token(client, db)
    args = {"delivery_fee_ils": 25}
    preview = _ok(_call(client, token, "update_page_details", args))
    shop.producer.description = "תיאור חדש"
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "update_page_details", _confirm_args(preview, args))
    )


# ---------------------------------------------------------------- preview = save


def test_a_single_price_moves_both_ends(client, db):
    shop, token = _token(client, db)
    _ok(
        _confirm(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "price_min_ils": 35},
        )
    )
    db.expire_all()
    bread = db.get(Product, shop.bread.id)
    assert (bread.price_min, bread.price_max) == (35, 35)


def test_a_price_range_low_end_above_the_high_end_is_refused_at_the_preview(client, db):
    shop, token = _token(client, db)  # cheese is 110-130
    message = _error(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(shop.cheese.id), "price_min_ils": 150},
        )
    )
    assert '\\"עד\\"' in message  # inside a JSON string


def test_the_preview_shows_the_allergen_rules_of_the_save(client, db):
    shop, token = _token(client, db)
    shop.bread.allergens = ["gluten"]
    db.commit()
    preview = _ok(
        _call(
            client,
            token,
            "update_product",
            {
                "product_id": str(shop.bread.id),
                "may_contain": ["gluten", "eggs"],
                "no_allergens": True,
            },
        )
    )
    assert preview["after"]["may_contain"] == ["eggs"]
    assert preview["after"]["no_allergens"] is False


def test_a_price_is_shown_as_it_will_be_stored(client, db):
    shop, token = _token(client, db)
    preview = _ok(
        _call(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "price_min_ils": 12.345},
        )
    )
    assert preview["after"]["price_min_ils"] == "12.35"


def test_stock_and_fields_save_together(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db)
    _ok(
        _confirm(
            client,
            token,
            "update_product",
            {"product_id": str(shop.bread.id), "price_min_ils": 33, "in_stock": False},
        )
    )
    db.expire_all()
    bread = db.get(Product, shop.bread.id)
    assert bread.price_min == 33
    assert bread.in_stock is False


def test_a_refused_field_save_leaves_the_stock_as_it_was(
    client,
    db,
    flag_on,  # noqa: F811
    monkeypatch,
):
    from fastapi import HTTPException

    shop, token = _token(client, db)
    assert shop.bread.in_stock is not False

    def refuse(*_a, **_k):
        raise HTTPException(status_code=422, detail="נדחה")

    monkeypatch.setattr(mcp_owner_page_writes, "update_owner_product", refuse)
    args = {"product_id": str(shop.bread.id), "price_min_ils": 33, "in_stock": False}
    assert "נדחה" in _error(_confirm(client, token, "update_product", args))
    db.expire_all()
    assert db.get(Product, shop.bread.id).in_stock is not False


def test_a_spent_product_token_is_refused_after_the_price_went_back(client, db):
    """ABA on a product: no row version, so the spent store is the guard."""
    shop, token = _token(client, db)
    old_price = shop.bread.price_min
    args = {"product_id": str(shop.bread.id), "price_min_ils": 41}
    preview = _ok(_call(client, token, "update_product", args))
    _ok(_call(client, token, "update_product", _confirm_args(preview, args)))
    db.query(Product).filter_by(id=shop.bread.id).update(
        {"price_min": old_price, "price_max": shop.bread.price_max}
    )
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "update_product", _confirm_args(preview, args))
    )
    db.expire_all()
    assert db.get(Product, shop.bread.id).price_min == old_price


def test_a_product_token_dies_when_another_field_changed(client, db):
    """The token binds the whole product, not only the fields it changes."""
    shop, token = _token(client, db)
    args = {"product_id": str(shop.bread.id), "price_min_ils": 42}
    preview = _ok(_call(client, token, "update_product", args))
    db.query(Product).filter_by(id=shop.bread.id).update({"description": "שאור"})
    db.commit()
    assert "does not match" in _error(
        _call(client, token, "update_product", _confirm_args(preview, args))
    )


# ---------------------------------------------------------------- after-work, budget, cap


def test_a_new_product_alerts_followers_after_the_save(client, db, monkeypatch):
    from app.services import alert_sends

    fired = []
    monkeypatch.setattr(
        alert_sends, "fire_alerts", lambda db, pid, kind, content: fired.append(kind)
    )
    _, token = _token(client, db)
    _ok(_confirm(client, token, "create_product", {"name": "לחם שיפון"}))
    assert fired == ["new_product"]


def test_the_write_budget_counts_saves_per_business(client, db, monkeypatch):
    shop, token = _token(client, db)
    monkeypatch.setattr(mcp_owner_page_writes, "WRITE_BUDGET", "1/hour")
    _ok(_confirm(client, token, "update_page_details", {"delivery_fee_ils": 5}))
    # A second app of the same business shares the budget.
    _, tokens = _connect(client, shop.owner)
    second = tokens["access_token"]
    assert "Too many" in _error(
        _confirm(client, second, "update_page_details", {"delivery_fee_ils": 6})
    )
    assert _producer(db, shop).delivery_fee == 5
    # Another business has its own.
    _, other_token = _token(client, db)
    _ok(_confirm(client, other_token, "update_page_details", {"delivery_fee_ils": 7}))


def test_a_refused_save_does_not_spend_the_budget(client, db, monkeypatch):
    shop, token = _token(client, db)
    monkeypatch.setattr(mcp_owner_page_writes, "WRITE_BUDGET", "1/hour")

    def refuse(*_a, **_k):
        from fastapi import HTTPException

        raise HTTPException(status_code=422, detail="נדחה")

    monkeypatch.setattr(mcp_owner_page_writes, "update_owner_producer", refuse)
    assert "נדחה" in _error(
        _confirm(client, token, "update_page_details", {"delivery_fee_ils": 5})
    )
    monkeypatch.undo()
    monkeypatch.setattr(approved_edit_moderation, "check_product", lambda *a, **k: None)
    monkeypatch.setattr(mcp_owner_page_writes, "WRITE_BUDGET", "1/hour")
    _ok(_confirm(client, token, "update_page_details", {"delivery_fee_ils": 5}))


def test_the_product_cap_is_checked_at_the_preview(client, db, monkeypatch):
    from app import limits

    _, token = _token(client, db)
    monkeypatch.setitem(limits.CAPS, "products", 1)
    message = _error(_call(client, token, "create_product", {"name": "עוד מוצר"}))
    assert limits._CAP_DETAIL["products"] in message


def test_days_ahead_to_order_save_and_clear(client, db):
    """MEH-4145: the same field as the dashboard's delivery card."""
    shop, token = _token(client, db)
    _ok(_confirm(client, token, "update_page_details", {"order_days_ahead": 4}))
    assert _producer(db, shop).order_lead_days == 4
    _ok(_confirm(client, token, "update_page_details", {"clear": ["order_days_ahead"]}))
    assert _producer(db, shop).order_lead_days is None
