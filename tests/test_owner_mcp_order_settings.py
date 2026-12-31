"""Owner MCP ordering settings (services/mcp_owner_order_settings.py, refs MEH-2109).

Sapir 13/12/2026: a business should be able to switch ordering on through the
MCP too. The write is preview, then confirm, like every owner write tool; the
save is the dashboard's (same schema checks); a field the app did not send
keeps its saved value; the read says why customers cannot order when they
cannot.
"""

from datetime import time

from app.models.product_orders import (
    CUSTOM_REQUEST_DEFAULT_LEAD_DAYS,
    ProducerOrderSettings,
    ProducerOrderWindow,
)
from app.services import approved_edit_moderation
from app.services.product_order_guards import default_order_settings
from app.services.mcp_owner_order_settings import _COLUMNS
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401


def _token(client, db, **settings):
    shop = Shop(db, **settings)
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, tokens["access_token"]


def _row(db, shop):
    db.expire_all()
    return (
        db.query(ProducerOrderSettings)
        .filter(ProducerOrderSettings.producer_id == shop.producer.id)
        .one()
    )


def _confirm(client, token, args):
    preview = _ok(_call(client, token, "update_order_settings", args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        "update_order_settings",
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_ordering_switches_on_only_after_the_confirm(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, enabled=False, business_id_number=None)
    args = {"enabled": True, "business_id_number": "512345679"}
    preview = _ok(_call(client, token, "update_order_settings", args))
    assert preview["before"] == {"enabled": False, "business_id_number": None}
    assert preview["after"] == {"enabled": True, "business_id_number": "512345679"}
    assert preview["action"].startswith("Switch ordering on")
    assert _row(db, shop).enabled is False

    done = _ok(
        _call(
            client,
            token,
            "update_order_settings",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert done["applied"] is True
    row = _row(db, shop)
    assert row.enabled is True and row.business_id_number == "512345679"


def test_switching_on_without_a_business_number_is_refused_at_the_preview(
    client,
    db,
    flag_on,  # noqa: F811
):
    shop, token = _token(client, db, enabled=False, business_id_number=None)
    message = _error(_call(client, token, "update_order_settings", {"enabled": True}))
    assert "מספר עוסק" in message
    assert _row(db, shop).enabled is False


def test_a_number_with_a_typing_mistake_is_refused_at_the_preview(
    client,
    db,
    flag_on,  # noqa: F811
):
    shop, token = _token(client, db)
    args = {"business_id_number": "512345678"}
    message = _error(_call(client, token, "update_order_settings", args))
    assert "טעות בהקלדה" in message
    assert _row(db, shop).business_id_number == "512345679"


def test_a_field_not_sent_keeps_its_saved_value(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, cancel_cutoff_hours=6, shabbat_observant=True)
    _ok(_confirm(client, token, {"min_order_ils": 80}))
    row = _row(db, shop)
    assert row.min_order_agorot == 8000
    assert row.cancel_cutoff_hours == 6 and row.shabbat_observant is True
    assert row.enabled is True and row.business_id_number == "512345679"


def test_a_token_dies_when_the_settings_changed_after_the_preview(
    client,
    db,
    flag_on,  # noqa: F811
):
    shop, token = _token(client, db)
    preview = _ok(_call(client, token, "update_order_settings", {"enabled": False}))
    row = _row(db, shop)
    row.lead_time_hours = 24  # she changed it in the dashboard meanwhile
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_order_settings",
            {
                "enabled": False,
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    assert _row(db, shop).enabled is True


def test_a_token_does_not_carry_to_other_arguments(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db)
    preview = _ok(_call(client, token, "update_order_settings", {"min_order_ils": 50}))
    _error(
        _call(
            client,
            token,
            "update_order_settings",
            {
                "enabled": False,
                "confirm": True,
                "confirm_token": preview["confirm_token"],
            },
        )
    )
    assert _row(db, shop).enabled is True


def test_invalid_slot_length_is_refused_at_the_preview(client, db, flag_on):  # noqa: F811
    _, token = _token(client, db)
    assert "slot_minutes" in _error(
        _call(client, token, "update_order_settings", {"slot_minutes": 45})
    )


def test_the_alcohol_mark_cannot_be_written(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db)
    assert "alcohol_licensed" in _error(
        _call(client, token, "update_order_settings", {"alcohol_licensed": True})
    )
    assert _row(db, shop).alcohol_licensed is False


def test_settings_write_needs_the_write_scope(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db)
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter_by(user_id=shop.owner.id).one()
    grant.scope = "business:read"
    db.commit()
    assert "business:write" in _error(
        _call(client, token, "update_order_settings", {"enabled": False})
    )
    assert _row(db, shop).enabled is True


def test_the_read_says_why_customers_cannot_order(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, enabled=False, business_id_number=None)
    db.query(ProducerOrderWindow).filter(
        ProducerOrderWindow.producer_id == shop.producer.id
    ).delete()
    db.commit()
    out = _ok(_call(client, token, "get_order_settings", {}))
    assert out["customers_can_order"] is False
    assert out["settings"]["enabled"] is False
    assert len(out["why_not"]) == 3  # off, no number, no hand-over times
    assert out["hand_over_times"] == []


def test_the_read_of_an_open_business_has_no_reasons(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, min_order_agorot=4550)
    shop.producer.status = "approved"
    db.commit()
    out = _ok(_call(client, token, "get_order_settings", {}))
    assert out["why_not"] == [] and out["customers_can_order"] is True
    assert out["settings"]["min_order_ils"] == 45.5
    assert {
        "day": "sunday",
        "start": "08:00",
        "end": "20:00",
        "fulfilment": "pickup",
    } in out["hand_over_times"]


def test_without_the_ordering_feature_the_tools_say_so(client, db):
    _, token = _token(client, db)
    assert "not switched on" in _error(_call(client, token, "get_order_settings", {}))


def test_clear_empties_the_minimum_order(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, min_order_agorot=5000)
    _ok(_confirm(client, token, {"clear": ["min_order_ils"]}))
    assert _row(db, shop).min_order_agorot is None


def test_a_value_and_its_clear_together_are_refused(client, db, flag_on):  # noqa: F811
    shop, token = _token(client, db, min_order_agorot=5000)
    message = _error(
        _call(
            client,
            token,
            "update_order_settings",
            {"min_order_ils": 40, "clear": ["min_order_ils"]},
        )
    )
    assert "not both" in message
    assert _row(db, shop).min_order_agorot == 5000


def test_a_new_notice_shows_and_moves_the_days_on_the_page(client, db, flag_on):  # noqa: F811
    """MEH-4145: she approves the public line's change, not only the hours."""
    shop, token = _token(client, db, lead_time_hours=72)
    shop.producer.order_lead_days = 3
    db.commit()
    args = {"lead_time_hours": 12}
    preview = _ok(_call(client, token, "update_order_settings", args))
    assert preview["page_change"] == {"order_days_ahead": {"before": 3, "after": None}}
    _ok(_confirm(client, token, {"lead_time_hours": 48}))
    db.expire_all()
    assert shop.producer.order_lead_days == 2
    same = _ok(_call(client, token, "update_order_settings", {"slot_minutes": 30}))
    assert "page_change" not in same


def test_a_page_that_states_no_days_shows_the_new_notice(client, db, flag_on):  # noqa: F811
    """MEH-4821: the page reads the notice of site orders, so she is told."""
    _, token = _token(client, db, lead_time_hours=24)
    args = {"lead_time_hours": 48}
    preview = _ok(_call(client, token, "update_order_settings", args))
    assert preview["page_change"] == {"order_days_ahead": {"before": 1, "after": 2}}


def test_the_first_save_of_a_new_business_works(client, db, flag_on):  # noqa: F811
    """Refs MEH-4467 (23/12/2026, on production): a business that never saved
    order settings has no row, and the defaults left out the two
    custom-request fields, so every first save failed."""
    shop, token = _token(client, db)
    db.query(ProducerOrderSettings).filter_by(producer_id=shop.producer.id).delete()
    db.commit()
    _ok(_confirm(client, token, {"business_id_number": "512345679"}))
    row = _row(db, shop)
    assert row.enabled is False and row.business_id_number == "512345679"
    assert row.custom_requests is False
    assert row.custom_lead_days == CUSTOM_REQUEST_DEFAULT_LEAD_DAYS


def test_the_defaults_cover_every_setting_the_tool_can_change(db, flag_on):  # noqa: F811
    """The next setting added to the tool fails here, not on a business."""
    defaults = default_order_settings(db, Shop(db).producer.id)
    assert set(_COLUMNS) - defaults.keys() == set()


def test_switching_on_brings_the_hours_days_to_the_page(client, db, flag_on):  # noqa: F811
    """The dashboard's switch does this (test_delivery_one_place.py); the app's
    save had its own copy of the steps and missed it (refs MEH-4467)."""
    shop, token = _token(client, db, enabled=False, business_id_number="512345679")
    shop.producer.offers_delivery = True
    shop.producer.delivery_zones = [{"name": "השרון", "delivery_days": ["שלישי"]}]
    db.add(
        ProducerOrderWindow(
            producer_id=shop.producer.id,
            weekday=4,
            start_time=time(9),
            end_time=time(12),
            fulfilment="delivery",
            zone_name="השרון",
        )
    )
    db.commit()
    _ok(_confirm(client, token, {"enabled": True}))
    db.expire_all()
    assert shop.producer.delivery_zones[0]["delivery_days"] == ["חמישי"]


def test_the_sellers_address_is_checked_saved_and_cleared(
    client,
    db,
    flag_on,  # noqa: F811
    monkeypatch,
):
    """MEH-4467: the same text check as the dashboard's save."""
    seen = []

    def check(texts, surface):
        if texts:
            seen.append((texts, surface))
        return "APPROVED"

    monkeypatch.setattr(approved_edit_moderation, "check_or_reject", check)
    shop, token = _token(client, db)
    _ok(_confirm(client, token, {"seller_address": "הרצל 5"}))
    assert _row(db, shop).seller_address == "הרצל 5"
    assert seen == [({"seller_address": "הרצל 5"}, "seller_address_content")]
    _ok(_confirm(client, token, {"clear": ["seller_address"]}))
    assert _row(db, shop).seller_address is None
