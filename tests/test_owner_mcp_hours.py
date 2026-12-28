"""Owner MCP: list the places of a business and change one place's regular
opening hours, preview then confirm, through the dashboard's own location save
(refs MEH-2109; Sapir 13/12/2026: an assistant may change the hours)."""

import uuid

from app.models import ProducerLocation
from conftest import add_main_address, make_producer
from _test_meh3263_order_route__common import Shop
from test_owner_mcp_oauth import _call, _connect
from test_owner_mcp_orders import _error, _ok


def _setup(client, db, hours="א׳-ה׳ 08:00-14:00"):
    shop = Shop(db)  # its main place: a primary branch (add_main_address)
    loc = db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).one()
    loc.opening_hours = hours
    db.commit()
    _, tokens = _connect(client, shop.owner)
    return shop, loc, tokens["access_token"]


def _hours(db, loc_id):
    db.expire_all()
    return db.get(ProducerLocation, loc_id).opening_hours


def _confirm(client, token, args):
    preview = _ok(_call(client, token, "update_opening_hours", args))
    assert preview["preview"] is True and preview["applied"] is False
    return _call(
        client,
        token,
        "update_opening_hours",
        {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
    )


def test_list_shows_each_place_with_its_hours(client, db):
    shop, loc, token = _setup(client, db)
    out = _ok(_call(client, token, "list_my_locations", {}))
    ids = {p["location_id"] for p in out["locations"]}
    assert ids == {
        str(x.id)
        for x in db.query(ProducerLocation).filter_by(producer_id=shop.producer.id)
    }
    main = out["locations"][0]  # the main place comes first
    assert main["location_id"] == str(loc.id) and main["is_primary"] is True
    assert main["opening_hours"] == "א׳-ה׳ 08:00-14:00"


def test_hours_change_only_after_confirm(client, db):
    _, loc, token = _setup(client, db)
    args = {
        "location_id": str(loc.id),
        "opening_hours": "א׳-ה׳ 07:00-15:00, ו׳ 07:00-12:00",
    }
    preview = _ok(_call(client, token, "update_opening_hours", args))
    assert preview["before"] == {"opening_hours": "א׳-ה׳ 08:00-14:00"}
    assert _hours(db, loc.id) == "א׳-ה׳ 08:00-14:00"
    out = _ok(_confirm(client, token, args))
    assert out["location"]["opening_hours"] == args["opening_hours"]
    assert _hours(db, loc.id) == args["opening_hours"]


def test_clear_removes_the_hours(client, db):
    _, loc, token = _setup(client, db)
    _ok(_confirm(client, token, {"location_id": str(loc.id), "clear": True}))
    assert _hours(db, loc.id) is None


def test_a_token_dies_when_the_hours_changed_in_the_dashboard(client, db):
    _, loc, token = _setup(client, db)
    args = {"location_id": str(loc.id), "opening_hours": "כל יום 10:00-20:00"}
    preview = _ok(_call(client, token, "update_opening_hours", args))
    loc.opening_hours = "שונה בלוח הבקרה"
    db.commit()
    assert "does not match" in _error(
        _call(
            client,
            token,
            "update_opening_hours",
            {**args, "confirm": True, "confirm_token": preview["confirm_token"]},
        )
    )
    assert _hours(db, loc.id) == "שונה בלוח הבקרה"


def test_another_business_place_is_unreachable(client, db):
    _, _, token = _setup(client, db)
    other = add_main_address(db, make_producer(db, name="משק אחר"))
    for target in (str(other.id), str(uuid.uuid4())):
        assert "No place" in _error(
            _call(
                client,
                token,
                "update_opening_hours",
                {"location_id": target, "opening_hours": "א׳ 09:00-10:00"},
            )
        )


def test_the_address_cannot_be_written(client, db):
    _, loc, token = _setup(client, db)
    assert "address" in _error(
        _call(
            client,
            token,
            "update_opening_hours",
            {"location_id": str(loc.id), "address": "רחוב אחר 5"},
        )
    )


def test_hours_writes_need_the_write_scope(client, db):
    shop, loc, token = _setup(client, db)
    from app.models.oauth import OAuthGrant

    grant = db.query(OAuthGrant).filter_by(user_id=shop.owner.id).one()
    grant.scope = "business:read"
    db.commit()
    assert "business:write" in _error(
        _call(
            client,
            token,
            "update_opening_hours",
            {"location_id": str(loc.id), "opening_hours": "א׳ 09:00-10:00"},
        )
    )
