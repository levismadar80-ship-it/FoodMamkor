"""Owner MCP: add, change and delete a place (refs MEH-2109).

Through the dashboard's own saves: the street never leaves the site and is
never set from here, a refusal comes before she is asked, a yes is good for
what she saw, and only her own rows are reached.
"""

from datetime import time

import pytest
from app.models import Producer, ProducerLocation, RescueOrder
from app.models.product_orders import ProducerOrderWindow
from app.services import approved_edit_moderation
from app.services.city_centroid import city_centroid
from _test_meh3263_order_route__common import Shop
from conftest import make_user
from test_meh2109_owner_mcp_product_setup import setup  # noqa: F401
from test_owner_mcp_orders import _error, _ok, flag_on  # noqa: F401
from test_rescue import _seed_offer

SAVE, DELETE = "save_location", "delete_location"
POINT = {"kind": "pickup", "city": "חדרה"}


@pytest.fixture
def s(setup, monkeypatch):  # noqa: F811
    setup.verdict = "APPROVED"
    monkeypatch.setattr(
        approved_edit_moderation, "moderate", lambda *_a, **_k: setup.verdict
    )
    setup.main = _places(setup)[0]
    return setup


def _places(s):
    s.db.expire_all()
    return (
        s.db.query(ProducerLocation)
        .filter_by(producer_id=s.shop.producer.id)
        .order_by(ProducerLocation.is_primary.desc(), ProducerLocation.created_at)
        .all()
    )


def _do(s, tool, args):
    """Preview, yes, and the same yes again, which must do nothing."""
    preview = _ok(s.call(tool, args))
    assert preview["preview"] is True and preview["applied"] is False
    sent = {**args, "confirm": True, "confirm_token": preview["confirm_token"]}
    done = _ok(s.call(tool, sent))
    count = len(_places(s))
    assert _error(s.call(tool, sent)) and len(_places(s)) == count
    return preview, done


def _new(s, **more):
    _, done = _do(s, SAVE, {**POINT, **more})
    return done["location"]


def _yes(s, tool, args):
    token = _ok(s.call(tool, args))["confirm_token"]
    return {**args, "confirm": True, "confirm_token": token}


# --- add


def test_a_pickup_point_is_added_by_its_town(s):
    args = {
        **POINT,
        "pickup_days": ["thursday", "tuesday"],
        "order_cutoff_day": "monday",
        "order_cutoff_time": "18:00",
        "pickup_note": "ליד הקיוסק",
    }
    preview, done = _do(s, SAVE, args)
    assert preview["before"] is None
    assert "not a street" in preview["effect"]
    assert "does not show the pickup note" in preview["effect"]
    # What she approved is what was saved.
    saved = {k: v for k, v in done["location"].items() if k != "location_id"}
    assert saved == preview["after"]
    assert saved["pickup_days"] == ["tuesday", "thursday"]
    row = _places(s)[1]
    assert (row.lat, row.lng) == city_centroid(s.db, "חדרה")
    assert row.location_precision == "approximate" and row.address is None
    assert row.pickup_days == ["שלישי", "חמישי"] and not row.is_primary


def test_a_first_branch_is_the_main_place(s):
    s.db.delete(s.main)
    s.db.commit()
    preview, done = _do(s, SAVE, {"kind": "branch", "city": "חדרה"})
    assert preview["after"]["is_primary"] and done["location"]["is_primary"]
    assert "own town becomes «חדרה»" in preview["effect"]
    assert s.db.get(Producer, s.shop.producer.id).city == "חדרה"


@pytest.mark.parametrize(
    "args",
    [
        {"kind": "pickup"},
        {"city": "חדרה"},
        {"kind": "kiosk", "city": "חדרה"},
        {"kind": "pickup", "city": "עיר שלא קיימת"},
        {**POINT, "make_primary": True},
        {**POINT, "address": "הרצל 5"},
        {**POINT, "pickup_days": ["Tuesday"]},
        {**POINT, "pickup_days": "tuesday"},
        {**POINT, "order_cutoff_day": "monday"},
        {**POINT, "place_features": ["dine_in"]},
        {**POINT, "label": ""},
        {"kind": "branch", "city": "חדרה", "pickup_days": ["tuesday"]},
    ],
)
def test_a_wrong_new_place_is_refused(s, args):
    assert _error(s.call(SAVE, args))
    assert len(_places(s)) == 1


def test_a_second_place_in_a_town_needs_a_name(s):
    _new(s)
    assert _error(s.call(SAVE, POINT))
    assert _new(s, label="הדוכן בשוק")["label"] == "הדוכן בשוק"


def test_a_rejected_text_is_not_saved(s):
    sent = _yes(s, SAVE, {**POINT, "label": "הדוכן בשוק"})
    s.verdict = "REJECTED"
    assert _error(s.call(SAVE, sent))
    assert len(_places(s)) == 1


# --- change


def test_a_place_is_changed_and_values_are_cleared(s):
    place = _new(s, pickup_days=["tuesday"], pickup_note="ליד הקיוסק")
    args = {
        "location_id": place["location_id"],
        "label": "הדוכן בשוק",
        "pickup_days": ["friday"],
        "clear": ["pickup_note"],
    }
    preview, done = _do(s, SAVE, args)
    assert preview["before"] == {
        "label": None,
        "pickup_days": ["tuesday"],
        "pickup_note": "ליד הקיוסק",
    }
    assert done["location"]["pickup_days"] == ["friday"]
    assert done["location"]["pickup_note"] is None
    assert "Nothing to change" in _error(s.call(SAVE, args))


def test_a_town_moves_only_without_a_street_or_a_pin(s):
    place = _new(s)
    move = {"location_id": place["location_id"], "city": "נתניה"}
    _do(s, SAVE, move)
    row = _places(s)[1]
    assert (row.lat, row.lng) == city_centroid(s.db, "נתניה")
    row.address = "הרצל 5"
    s.db.commit()
    assert "dashboard" in _error(s.call(SAVE, {**move, "city": "חדרה"}))
    row = _places(s)[1]
    row.address, row.lat = None, 32.001
    s.db.commit()
    assert "dashboard" in _error(s.call(SAVE, {**move, "city": "חדרה"}))


def test_the_street_is_never_read_out(s):
    s.main.address, s.main.location_precision = "הרצל 5", "approximate"
    s.db.commit()
    out = _ok(s.call("list_my_locations", {}))
    assert "הרצל" not in str(out)
    assert out["locations"][0]["shows_street"] is False
    s.db.get(ProducerLocation, s.main.id).location_precision = "exact"
    s.db.commit()
    out = _ok(s.call("list_my_locations", {}))
    assert "הרצל" not in str(out) and out["locations"][0]["shows_street"] is True


def test_another_branch_becomes_the_main_place(s):
    branch = _new(s, kind="branch")
    main = {"location_id": str(s.main.id)}
    assert _error(s.call(SAVE, {**main, "kind": "pickup"}))
    assert _error(s.call(SAVE, {**main, "make_primary": False}))
    assert _error(s.call(DELETE, main))
    args = {"location_id": branch["location_id"], "make_primary": True}
    preview, _ = _do(s, SAVE, args)
    assert "own town becomes «חדרה»" in preview["effect"]
    assert str(_places(s)[0].id) == branch["location_id"]
    _do(s, DELETE, main)
    assert len(_places(s)) == 1


def test_a_point_made_a_branch_loses_its_days(s):
    place = _new(s, pickup_days=["tuesday"])
    args = {"location_id": place["location_id"], "kind": "branch"}
    preview, done = _do(s, SAVE, args)
    assert preview["after"]["pickup_days"] == done["location"]["pickup_days"] == []
    assert "no pickup days" in preview["effect"]


def test_days_that_the_order_times_decide_are_told(s):
    place = _new(s)
    s.db.add(_window(s, place))
    s.db.commit()
    args = {"location_id": place["location_id"], "pickup_days": ["friday"]}
    assert "shows those days instead" in _ok(s.call(SAVE, args))["effect"]


def test_a_place_changed_meanwhile_needs_a_new_yes(s):
    place = _new(s)
    sent = _yes(s, SAVE, {"location_id": place["location_id"], "phone": "0501234567"})
    _places(s)[1].label = "שם אחר"
    s.db.commit()
    assert "does not match" in _error(s.call(SAVE, sent))
    assert _places(s)[1].phone is None


def test_another_business_place_is_not_reached(s):
    other = Shop(s.db).producer
    theirs = s.db.query(ProducerLocation).filter_by(producer_id=other.id).first()
    for tool, more in ((SAVE, {"label": "שלי עכשיו"}), (DELETE, {})):
        args = {"location_id": str(theirs.id), **more}
        assert "No place with that id" in _error(s.call(tool, args))


# --- delete


def _window(s, place):
    return ProducerOrderWindow(
        producer_id=s.shop.producer.id,
        weekday=2,
        start_time=time(9),
        end_time=time(12),
        fulfilment="pickup",
        location_id=place["location_id"],
    )


def test_what_goes_with_a_place_is_told_and_bound(s):
    place = _new(s)
    args = {"location_id": place["location_id"]}
    assert _ok(s.call(DELETE, args))["effect"] is None
    sent = _yes(s, DELETE, args)
    s.db.add(_window(s, place))
    s.db.commit()
    assert "does not match" in _error(s.call(DELETE, sent))
    preview, done = _do(s, DELETE, args)
    assert "weekly order times set for this place alone (1)" in preview["effect"]
    assert done["deleted"] == place["location_id"]
    assert s.db.query(ProducerOrderWindow).filter_by(
        location_id=place["location_id"]
    ).count() == 0  # fmt: skip


def test_a_place_with_reserved_bags_stays(s):
    place = _new(s)
    point = _places(s)[1]
    offer = _seed_offer(s.db, point, qty_left=3)
    args = {"location_id": place["location_id"]}
    assert "surprise bags waiting there (1)" in _ok(s.call(DELETE, args))["effect"]
    buyer = make_user(s.db, email="bag@example.com")
    s.db.flush()
    s.db.add(
        RescueOrder(offer_id=offer.id, user_id=buyer.id, qty=1, pickup_code="0431")
    )
    s.db.commit()
    assert "שריינו" in _error(s.call(DELETE, args))
    assert len(_places(s)) == 2
