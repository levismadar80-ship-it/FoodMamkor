"""MEH-4572 chunk D — a menu group can have serving hours («ארוחת בוקר»
08:00–12:00, Israel clock). Its dishes take a slot only when the slot starts
inside them; the order menu says so per dish (`serve_hours`) and the order
route refuses the rest in Hebrew. A «day» business agrees the hour later, so
nothing is refused for it. Hours left out of a groups write are kept.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop, send
from app.api_errors import detail_text

flag_on = route.flag_on
sent = route.sent

GROUPS = "/producers/me/product-groups"
IL = ZoneInfo("Asia/Jerusalem")
BREAKFAST = {"start": "08:00", "end": "12:00"}


def _breakfast(client, shop, hours=BREAKFAST):
    res = client.put(GROUPS, json={"groups": [{"name": "ארוחת בוקר", "hours": hours}]}, headers=shop.headers)
    assert res.status_code == 200, res.text
    group = res.json()[0]
    moved = client.put(f"/producers/me/products/{shop.bread.id}/group", json={"group_id": group["id"]}, headers=shop.headers)
    assert moved.status_code == 200, moved.text
    return group


def _slot_at(client, shop, hour):
    """The first pickup slot that starts at this Israel hour, after the first."""
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    for s in menu["slots"][1:]:
        start = datetime.fromisoformat(s["start"]).astimezone(IL)
        if s["fulfilment"] == "pickup" and start.hour == hour:
            return s["start"]
    raise AssertionError(f"no slot at {hour}")


def test_the_owner_sets_hours_and_a_write_without_them_keeps_them(client, db):
    shop = Shop(db)
    group = _breakfast(client, shop)
    assert group["hours"] == BREAKFAST
    renamed = client.put(GROUPS, json={"groups": [{"id": group["id"], "name": "בוקר"}]}, headers=shop.headers)
    assert renamed.json()[0]["hours"] == BREAKFAST
    cleared = client.put(GROUPS, json={"groups": [{"id": group["id"], "name": "בוקר", "hours": None}]}, headers=shop.headers)
    assert cleared.json()[0].get("hours") is None


def test_bad_hours_are_refused_in_hebrew(client, db):
    shop = Shop(db)
    for hours in ({"start": "12:00", "end": "08:00"}, {"start": "8", "end": "12:00"}, {"start": "24:00", "end": "25:00"}, {"start": "08:00", "end": "123456"}):
        res = client.put(GROUPS, json={"groups": [{"name": "בוקר", "hours": hours}]}, headers=shop.headers)
        assert res.status_code == 422, hours
        assert "שעות ההגשה" in res.text


def test_the_menu_names_a_dish_s_hours(client, db, flag_on):
    shop = Shop(db)
    _breakfast(client, shop)
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    by_id = {p["id"]: p for p in menu["products"]}
    assert by_id[str(shop.bread.id)]["serve_hours"] == BREAKFAST
    assert by_id[str(shop.cheese.id)]["serve_hours"] is None


def test_an_order_outside_the_hours_is_refused_and_inside_goes_through(client, db, flag_on, sent):
    shop = Shop(db)
    _breakfast(client, shop)
    late = send(client, shop, sent, slot_start=_slot_at(client, shop, 15))
    assert late.status_code == 409, late.text
    assert "מוגש רק בין 08:00 ל-12:00" in detail_text(late.json()["detail"])
    early = send(client, shop, sent, slot_start=_slot_at(client, shop, 9))
    assert early.status_code in (200, 201), early.text


def test_the_start_is_inside_and_the_end_is_not(client, db, flag_on, sent):
    shop = Shop(db)
    _breakfast(client, shop, {"start": "09:00", "end": "15:00"})
    at_end = send(client, shop, sent, slot_start=_slot_at(client, shop, 15))
    assert at_end.status_code == 409, at_end.text
    at_start = send(client, shop, sent, slot_start=_slot_at(client, shop, 9))
    assert at_start.status_code in (200, 201), at_start.text


def test_the_dish_named_is_the_one_outside_its_hours(client, db, flag_on, sent):
    shop = Shop(db)
    _breakfast(client, shop)
    items = [{"product_id": str(shop.cheese.id), "qty": 1}, {"product_id": str(shop.bread.id), "qty": 1}]
    res = send(client, shop, sent, items=items, slot_start=_slot_at(client, shop, 15))
    assert res.status_code == 409, res.text
    assert shop.bread.name in res.json()["detail"]["message"]
    assert shop.cheese.name not in res.json()["detail"]["message"]


def test_a_dish_whose_group_was_deleted_takes_any_slot(client, db, flag_on, sent):
    shop = Shop(db)
    _breakfast(client, shop)
    shop.bread.group_id = "00000000-0000-4000-8000-0000000000ff"  # no such group any more
    db.commit()
    res = send(client, shop, sent, slot_start=_slot_at(client, shop, 15))
    assert res.status_code in (200, 201), res.text


def test_the_admin_write_keeps_hours_it_is_sent_without(client, db):
    from tests.conftest import auth_header, make_user

    shop = Shop(db)
    group = _breakfast(client, shop)
    admin = make_user(db, role="admin", email="hours-admin@example.com")
    url = f"/admin/producers/{shop.id}/product-groups"
    res = client.put(url, json={"groups": [{"id": group["id"], "name": "בוקר"}]}, headers=auth_header(admin))
    assert res.status_code == 200, res.text
    assert res.json()[0]["hours"] == BREAKFAST


def test_a_dish_outside_any_group_with_hours_takes_any_slot(client, db, flag_on, sent):
    shop = Shop(db)
    _breakfast(client, shop)
    res = send(client, shop, sent, items=[{"product_id": str(shop.cheese.id), "qty": 1}], slot_start=_slot_at(client, shop, 15))
    assert res.status_code in (200, 201), res.text


def test_a_day_business_agrees_the_hour_later_so_nothing_is_refused(client, db, flag_on, sent):
    shop = Shop(db, time_mode="day")
    _breakfast(client, shop, {"start": "05:00", "end": "06:00"})
    res = send(client, shop, sent)
    assert res.status_code in (200, 201), res.text
    menu = client.get(f"/producers/{shop.id}/order-menu").json()
    by_id = {p["id"]: p for p in menu["products"]}
    assert by_id[str(shop.bread.id)]["serve_hours"] is None
