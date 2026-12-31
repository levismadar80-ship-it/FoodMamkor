"""MEH-3625: two editors on the records whose form sends a whole list or
object: hours, delivery, payment, the offer, recipes, a product's variants,
the menu groups, the bag list, a site page and the admin settings.

Every case opens the form twice and plays the same three saves: one editor
changes the value, the second sends it back untouched (kept), the second
changes it too (409).
"""

import copy
from datetime import timedelta

import pytest
from app.config import settings
from app.models.models import Product
from app.schemas.producer import ProducerUpdate
from app.services.edit_conflict import merge_with_newer
from app.utils.clock import israel_today
from conftest import auth_header, make_producer, make_user


@pytest.fixture()
def shop(db):
    producer = make_producer(db, name="משק לבדיקה", status="approved")
    owner = make_user(db, role="producer", email="owner-3625@example.com")
    owner.producer_id = producer.id
    db.commit()
    admin = make_user(db, role="admin", email="admin-3625@example.com")
    return producer, auth_header(owner), auth_header(admin)


def _refused(resp):
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "edit_conflict"


def _ok(resp):
    assert resp.status_code == 200, resp.text
    return resp.json()


SOON = (israel_today() + timedelta(days=9)).isoformat()
LATER = (israel_today() + timedelta(days=12)).isoformat()
MORNING = [{"open": "08:00", "close": "12:00"}]
EVENING = [{"open": "16:00", "close": "20:00"}]


def _offer(threshold):
    return {
        "offer_type": "free_delivery_above",
        "threshold_value": threshold,
        "threshold_unit": "ils",
        "headline": None,
        "expires_at": SOON,
    }


def _city(name, fee):
    return {"city": name, "delivery_fee": fee, "delivery_days": ["ראשון", "שלישי"]}


# field: (stored before both opened, the first editor's, the second's)
CARDS = {
    "special_hours": (
        {SOON: {"ranges": MORNING, "note": "ערב חג"}},
        {SOON: {"ranges": []}},
        {SOON: {"ranges": EVENING}},
    ),
    "order_window": (
        {"sunday": MORNING},
        {"sunday": MORNING, "monday": MORNING},
        {"friday": MORNING},
    ),
    "extra_hours": (
        [{"kind": "kitchen", "always_open": False, "hours": {"sunday": MORNING}}],
        [{"kind": "kitchen", "always_open": True, "hours": None}],
        [{"kind": "self_service", "always_open": True, "hours": None}],
    ),
    "payment_info": (
        {"methods": ["cash"], "timing": None, "note": None},
        {"methods": ["cash"], "timing": None, "note": "אפשר גם מזומן"},
        {"methods": [], "timing": None, "note": "תשלום באיסוף"},
    ),
    "active_offer": (_offer(200), _offer(300), None),
    "producer_license_number": ("12345", "54321", "99999"),
    "logo_url": (None, "https://res.cloudinary.com/x/image/upload/a.jpg", None),
}


@pytest.mark.parametrize("field", CARDS)
def test_business_card(client, shop, field):
    _, owner, _ = shop
    before, first, second = CARDS[field]
    _ok(client.put("/producers/me", json={field: before}, headers=owner))
    opened = _ok(client.get("/producers/me", headers=owner))[field]

    def save(value):
        body = {field: value, "seen": {field: opened}}
        return client.put("/producers/me", json=body, headers=owner)

    _ok(save(first))
    stored = _ok(client.get("/producers/me", headers=owner))[field]
    assert stored != opened
    _ok(save(before))  # untouched in the second window: the first one's stays
    assert _ok(client.get("/producers/me", headers=owner))[field] == stored
    _ok(save(first))  # both ended on the same value
    if second != before:
        _refused(save(second))


def test_delivery_card(client, shop):
    """Delivery is one edit: the rows, the zones and the switches together."""
    _, owner, _ = shop
    before = {
        "offers_delivery": True,
        "delivery_areas": [_city("עכו", 20), _city("חיפה", 30)],
        "delivery_zones": [],
    }
    _ok(client.put("/producers/me", json=before, headers=owner))
    opened = _ok(client.get("/producers/me", headers=owner))

    def save(**changes):
        body = {**before, **changes}
        seen = {k: opened[k] for k in body}
        return client.put("/producers/me", json={**body, "seen": seen}, headers=owner)

    untouched = _ok(save())
    assert len(untouched["delivery_areas"]) == 2
    _ok(save(delivery_areas=[_city("עכו", 25), _city("חיפה", 30)]))
    kept = _ok(save())
    fees = {a["city"]: a["delivery_fee"] for a in kept["delivery_areas"]}
    assert fees == {"עכו": 25, "חיפה": 30}
    _refused(save(delivery_areas=[_city("צפת", 40)]))
    _refused(save(offers_delivery=False))


def test_delivery_zones_echoed_back_are_not_an_edit(client, shop):
    _, owner, _ = shop
    zone = {"name": "צפון", "cities": ["עכו", "חיפה"], "delivery_fee": 25}
    _ok(
        client.put(
            "/producers/me",
            json={"offers_delivery": True, "delivery_zones": [zone]},
            headers=owner,
        )
    )
    opened = _ok(client.get("/producers/me", headers=owner))
    body = {"delivery_zones": [zone], "order_lead_days": 2}
    seen = {k: opened[k] for k in body}
    other = {**zone, "delivery_fee": 35}
    _ok(client.put("/producers/me", json={"delivery_zones": [other]}, headers=owner))
    after = _ok(client.put("/producers/me", json={**body, "seen": seen}, headers=owner))
    assert after["delivery_zones"][0]["delivery_fee"] == 35
    assert after["order_lead_days"] == 2


def _special(value, seen, now):
    data = ProducerUpdate(special_hours=value, seen={"special_hours": seen})
    kept = merge_with_newer(data, {"special_hours": now})
    return "special_hours" in kept.model_fields_set


def test_dates_that_passed_and_usual_hours_are_nobodys_edit():
    """A passed date drops out of the form, and «as usual» follows the week."""
    gone = (israel_today() - timedelta(days=3)).isoformat()
    usual = {"as_usual": True, "ranges": MORNING}
    opened = {gone: {"ranges": MORNING}, SOON: usual}
    now = {SOON: {**usual, "ranges": EVENING}}
    mine = {SOON: usual, LATER: {"ranges": []}}
    assert _special(mine, opened, now)  # saved, not refused
    closed, open_day = {SOON: {"ranges": []}}, {SOON: {"ranges": MORNING}}
    assert not _special(closed, closed, open_day)


# ---------- records of their own ----------


def _recipe(client, owner, product):
    recipe = {
        "title": "סלט עגבניות",
        "ingredients": "שלוש עגבניות, מלח ושמן זית",
        "instructions": "חותכים, מתבלים ומגישים",
        "product_ids": [str(product.id)],
    }
    made = client.post("/producers/me/recipes", json=recipe, headers=owner)
    assert made.status_code in (200, 201), made.text
    return made.json(), recipe


@pytest.fixture()
def product(db, shop):
    row = Product(producer_id=shop[0].id, name="עגבניות", price_min=10)
    db.add(row)
    db.commit()
    return row


def test_recipe(client, shop, product):
    _, owner, _ = shop
    opened, form = _recipe(client, owner, product)
    url = f"/producers/me/recipes/{opened['id']}"
    seen = {k: opened.get(k) for k in form}

    def save(**changes):
        body = {**form, **changes, "seen": seen}
        return client.patch(url, json=body, headers=owner)

    _ok(save(title="סלט עגבניות ובצל"))
    after = _ok(save(servings=4))
    assert (after["title"], after["servings"]) == ("סלט עגבניות ובצל", 4)
    _refused(save(title="סלט קיץ"))


def test_product_variants(client, shop, product):
    _, owner, _ = shop
    url = f"/products/{product.id}/variants"
    small = {"name": "קטן", "price_agorot": 1000, "in_stock": True}
    opened = _ok(client.put(url, json={"variants": [small]}, headers=owner))["variants"]

    def save(rows):
        body = {"variants": rows, "seen": {"variants": opened}}
        return client.put(url, json=body, headers=owner)

    mine = {k: opened[0][k] for k in ("id", "name", "price_agorot", "in_stock")}
    _ok(save([{**mine, "in_stock": False}]))
    assert _ok(save([mine]))["variants"][0]["in_stock"] is False
    _refused(save([{**mine, "price_agorot": 2000}]))


def test_product_groups(client, shop):
    _, owner, _ = shop
    url = "/producers/me/product-groups"
    opened = _ok(client.put(url, json={"groups": [{"name": "ירקות"}]}, headers=owner))
    first = {"id": opened[0]["id"], "name": "ירקות"}

    def save(groups):
        body = {"groups": groups, "seen": {"groups": opened}}
        return client.put(url, json=body, headers=owner)

    both = _ok(save([first, {"name": "פירות"}]))
    assert [g["name"] for g in both] == ["ירקות", "פירות"]
    _refused(save([first, {"name": "ביצים"}]))  # would have deleted «פירות»
    assert [g["name"] for g in _ok(client.get(url, headers=owner))] == [
        "ירקות",
        "פירות",
    ]


def test_bag_list(client, shop, monkeypatch):
    monkeypatch.setattr(settings, "rescue_bags_enabled", True, raising=False)
    _, owner, _ = shop
    url = "/producers/me/rescue/typical-items"
    opened = _ok(client.get(url, headers=owner))

    def save(items, allergens):
        body = {"items": items, "allergens": allergens, "seen": opened}
        return client.put(url, json=body, headers=owner)

    _ok(save(["לחם"], []))
    after = _ok(save([], ["gluten"]))
    assert (after["items"], after["allergens"]) == (["לחם"], ["gluten"])
    _refused(save(["חלות"], []))


@pytest.mark.parametrize("junk", ["x", 5, ["x"], [["x"]], [{"id": ["x"]}], {"a": 1}])
def test_a_malformed_seen_is_refused_not_a_crash(client, shop, junk):
    _, owner, admin = shop
    url = "/producers/me/product-groups"
    groups = _ok(client.put(url, json={"groups": [{"name": "ירקות"}]}, headers=owner))
    timed = [{"id": groups[0]["id"], "name": "פירות", "hours": None}]
    body = {"groups": timed, "seen": {"groups": junk}}
    resp = client.put(url, json=body, headers=owner)
    assert resp.status_code in (409, 422), resp.text
    body = {"items": [{"label": "תמונות ברורות"}], "seen": {"items": junk}}
    resp = client.put("/admin/checklist-items", json=body, headers=admin)
    # An object where the list belongs is read as «nothing sent», so it saves.
    assert resp.status_code == (200 if isinstance(junk, dict) else 409), resp.text


def test_a_malformed_delivery_zone_in_seen_is_not_a_crash(client, shop):
    _, owner, _ = shop
    zones = [{"name": "צפון", "cities": ["חיפה"], "delivery_fee": 20}]
    junk = [{"name": "צפון", "cities": ["עכו", 5, None]}]
    body = {"delivery_zones": zones, "seen": {"delivery_zones": junk}}
    resp = client.put("/producers/me", json=body, headers=owner)
    assert resp.status_code == 409, resp.text


# ---------- the admin's screens ----------


def test_site_page(client, shop):
    _, _, admin = shop
    url = "/admin/pages/about"
    opened = _ok(client.get(url, headers=admin))

    def save(title, body):
        seen = {"title": opened["title"], "body": opened["body"]}
        sent = {"title": title, "body": body, "seen": seen}
        return client.put(url, json=sent, headers=admin)

    _ok(save("אודות", opened["body"]))
    after = _ok(save(opened["title"], "מי אנחנו"))
    assert (after["title"], after["body"]) == ("אודות", "מי אנחנו")
    _refused(save("עלינו", opened["body"]))


def test_admin_settings(client, shop):
    _, _, admin = shop
    url = "/admin/settings"
    opened = _ok(client.get(url, headers=admin))
    key = "friday_mode_override"

    def save(changes):
        body = {**changes, "seen": {k: opened[k] for k in changes}}
        return client.put(url, json=body, headers=admin)

    _ok(save({key: "true"}))
    other = next(k for k, v in opened.items() if k != key and isinstance(v, str))
    _ok(save({other: "3"}))
    after = _ok(client.get(url, headers=admin))
    assert (str(after[key]).lower(), after[other]) == ("true", "3")
    _refused(save({other: "4"}))


def test_checklist(client, shop):
    _, _, admin = shop
    url = "/admin/checklist-items"
    first = {"label": "תמונות ברורות", "hint": None, "active": True}
    opened = _ok(client.put(url, json={"items": [first]}, headers=admin))
    mine = [{k: i[k] for k in ("id", "label", "hint", "active")} for i in opened]

    def save(items):
        body = {"items": items, "seen": {"items": opened}}
        return client.put(url, json=body, headers=admin)

    renamed = copy.deepcopy(mine)
    renamed[0]["label"] = "תמונות חדות"
    _ok(save(renamed))
    assert _ok(save(mine))[0]["label"] == "תמונות חדות"
    _refused(save([{**mine[0], "label": "תמונה אחת לפחות"}, *mine[1:]]))
