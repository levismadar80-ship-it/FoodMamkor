# ruff: noqa: F811 — fixtures reused from other test files are injected by name.
"""MEH-3625, second half: two windows open the same form, on the records that
were left out the first time: a question and its answer, the ordering settings,
the week of order times, an add-on group and its dishes, the surprise-bag
routine.

Every case plays the same story. One window saves a change; the second one,
opened before it, then saves (a) without touching that part: the change stays,
or (b) after changing the same part: 409, and the first change stays.
"""

from types import SimpleNamespace

import pytest
from app.schemas.product_options import ProductOptionGroupIn
from app.schemas.rescue_schedule import RescueScheduleEditIn
from app.services import product_options
from app.models import product_prices
from app.services import rescue_routine_writes as routine_writes
from fastapi import HTTPException
from tests import test_meh3263_order_route as route
from tests._test_meh3263_order_route__common import Shop
from tests.conftest import auth_header, make_producer, make_user
from tests.test_rescue import rescue_on, shop  # noqa: F401

flag_on = route.flag_on


def _ok(resp):
    assert resp.status_code == 200, resp.text
    return resp.json()


def _refused(resp):
    assert resp.status_code == 409, resp.text
    assert resp.json()["detail"]["code"] == "edit_conflict"


@pytest.fixture()
def owner(db):
    producer = make_producer(db, name="משק לבדיקה", status="approved")
    user = make_user(db, role="producer", email="owner-3625b@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    return auth_header(user)


# --- a question and its answer ------------------------------------------------

FAQ = {"question": "אפשר להגיע בשבת?", "answer": "לא, אנחנו סגורים."}


def _faq(client, owner, monkeypatch):
    from app.services import approved_edit_moderation as moderation

    monkeypatch.setattr(moderation, "check_or_reject", lambda texts, surface: "OK")
    resp = client.post("/producers/me/faqs", json=FAQ, headers=owner)
    assert resp.status_code == 201, resp.text
    url = f"/producers/me/faqs/{resp.json()['id']}"

    def save(**change):
        body = {**FAQ, **change, "seen": FAQ}
        return client.put(url, json=body, headers=owner)

    return save


def test_faq_both_changed_the_answer(client, owner, monkeypatch):
    save = _faq(client, owner, monkeypatch)
    _ok(save(answer="כן, עד 14:00."))
    _refused(save(answer="רק בתיאום מראש."))
    # The question goes with its answer: half from each window is refused too.
    _refused(save(question="פתוחים בשבת?"))
    assert _ok(save(answer="כן, עד 14:00."))["answer"] == "כן, עד 14:00."


# --- the ordering settings ----------------------------------------------------

SETTINGS_URL = "/producers/me/order-settings"
SETTINGS = {
    "enabled": False,
    "auto_confirm": False,
    "auto_confirm_slot_cap": None,
    "cancel_cutoff_hours": 24,
    "shabbat_observant": False,
    "min_order_agorot": 5000,
    "slot_minutes": 60,
    "lead_time_hours": 3,
    "business_id_number": None,
}


def _settings(client, owner):
    _ok(client.put(SETTINGS_URL, json=SETTINGS, headers=owner))
    opened = _ok(client.get(SETTINGS_URL, headers=owner))
    seen = {field: opened[field] for field in SETTINGS}

    def save(**change):
        body = {**SETTINGS, **change, "seen": seen}
        return client.put(SETTINGS_URL, json=body, headers=owner)

    return save


def test_order_settings_keep_what_the_other_window_changed(client, owner, flag_on):
    save = _settings(client, owner)
    _ok(save(min_order_agorot=9000))
    stored = _ok(save(lead_time_hours=8))
    assert (stored["min_order_agorot"], stored["lead_time_hours"]) == (9000, 8)


def test_order_settings_both_changed(client, owner, flag_on):
    save = _settings(client, owner)
    _ok(save(min_order_agorot=9000))
    _refused(save(min_order_agorot=7000))
    # Automatic confirmation and its cap are one decision.
    _ok(save(auto_confirm=True, auto_confirm_slot_cap=4))
    _refused(save(auto_confirm_slot_cap=9))
    now = _ok(client.get(SETTINGS_URL, headers=owner))
    assert (now["min_order_agorot"], now["auto_confirm_slot_cap"]) == (9000, 4)


# --- the week of order times --------------------------------------------------

WEEK_URL = "/producers/me/order-windows"


def _window(weekday, start="10:00", end="12:00"):
    return {
        "weekday": weekday,
        "start_time": start,
        "end_time": end,
        "fulfilment": "pickup",
    }


def test_the_week_of_order_times(client, owner, flag_on):
    first = [_window(1), _window(4)]
    opened = _ok(client.put(WEEK_URL, json={"windows": first}, headers=owner))
    seen = {"windows": opened["windows"]}

    def save(windows):
        return client.put(
            WEEK_URL, json={"windows": windows, "seen": seen}, headers=owner
        )

    def days():
        week = _ok(client.get(WEEK_URL, headers=owner))["windows"]
        return sorted(w["weekday"] for w in week)

    # The same rows in another order are not a change.
    _ok(save(first[::-1]))
    _ok(save([*first, _window(5)]))
    _ok(save(first))
    assert days() == [1, 4, 5]
    _refused(save([_window(2)]))
    assert days() == [1, 4, 5]


def test_an_empty_week_opened_twice(client, owner, flag_on):
    def save(windows):
        body = {"windows": windows, "seen": {"windows": []}}
        return client.put(WEEK_URL, json=body, headers=owner)

    _ok(save([_window(1)]))
    _refused(save([_window(3)]))


# --- an add-on group and its dishes -------------------------------------------

GROUPS_URL = "/producers/me/option-groups"
EXTRAS = {
    "name": "תוספות",
    "min_select": 0,
    "max_select": 2,
    "max_per_option": 1,
    "options": [
        {"name": "גבינה", "price_agorot": 500},
        {"name": "זיתים", "price_agorot": 300},
    ],
}


def test_an_add_on_group(client, db, flag_on):
    place = Shop(db)
    headers = place.headers
    created = client.post(GROUPS_URL, json=EXTRAS, headers=headers)
    assert created.status_code == 201, created.text
    opened = created.json()
    url = f"{GROUPS_URL}/{opened['id']}"
    options = [{**o, "price_agorot": 700} for o in opened["options"]]

    def save(**change):
        body = {**EXTRAS, "options": opened["options"], **change, "seen": opened}
        return client.put(url, json=body, headers=headers)

    _ok(save(name="תוספות לכריך"))
    stored = _ok(save(options=options))
    assert stored["name"] == "תוספות לכריך"
    assert [o["price_agorot"] for o in stored["options"]] == [700, 700]
    _refused(save(name="משהו אחר"))
    # The add-ons are one list: a price from there and a removal from here clash.
    _refused(save(options=opened["options"][:1]))

    # Its dishes, from the group's side and from the dish's.
    dish = str(place.bread.id)
    links = f"/products/{dish}/option-groups"
    dishes = f"{url}/products"
    _ok(client.put(dishes, json={"product_ids": [dish]}, headers=headers))
    stale = {"product_ids": [], "seen": {"product_ids": []}}
    kept = _ok(client.put(dishes, json=stale, headers=headers))
    assert kept["product_ids"] == [dish]
    body = {"group_ids": [], "seen": {"group_ids": []}}
    assert len(_ok(client.put(links, json=body, headers=headers))) == 1

    # The dish holds [sauces, extras], the form sends the library's order: an
    # untouched form is still untouched, and a third group is kept.
    names = ("רטבים", "לחם")
    sauces, bread = (
        client.post(GROUPS_URL, json={**EXTRAS, "name": n}, headers=headers).json()["id"]
        for n in names
    )
    first, extras = [sauces, opened["id"]], opened["id"]
    _ok(client.put(links, json={"group_ids": first}, headers=headers))
    _ok(client.put(links, json={"group_ids": [*first, bread]}, headers=headers))
    body = {"group_ids": [extras, sauces], "seen": {"group_ids": first}}
    kept = _ok(client.put(links, json=body, headers=headers))
    assert [g["id"] for g in kept] == [*first, bread]


# --- the surprise-bag routine -------------------------------------------------

ROUTINE = {
    "weekdays": 127,
    "pickup_start": "18:00",
    "pickup_end": "20:00",
    "cancel_minutes": 60,
    "qty": 4,
    "price_agorot": 1500,
    "value_min_agorot": None,
    "value_max_agorot": None,
    "paused": False,
    "day_hours": [],
}
NO_ROUTINE = dict.fromkeys(ROUTINE)


def test_the_routine_through_the_route(client, shop, rescue_on):
    url = f"/producers/me/rescue/locations/{shop['location'].id}/schedule"
    headers = auth_header(shop["owner"])

    def save(seen, **change):
        body = {**ROUTINE, **change, "seen": seen}
        return client.put(url, json=body, headers=headers)

    _ok(save(NO_ROUTINE, paused=True))
    _refused(save(NO_ROUTINE, qty=9))
    paused = {**ROUTINE, "paused": True}
    _ok(save(paused, paused=True, price_agorot=2000))
    stored = _ok(save(paused, paused=True, qty=6))["schedule"]
    assert (stored["price_agorot"], stored["qty"]) == (2000, 6)


# --- the same rules with no database ------------------------------------------


def _group():
    options = [
        {"id": "7f0c1d9e-0000-4000-8000-000000000001", "name": "גבינה"},
        {"id": "7f0c1d9e-0000-4000-8000-000000000002", "name": "זיתים"},
    ]
    return SimpleNamespace(
        id="g", name="תוספות", min_select=0, max_select=2, max_per_option=1,
        options=options,
    )  # fmt: skip


def test_a_group_keeps_a_field_this_form_left_alone():
    group = _group()
    opened = product_prices.group_dict(group)
    group.name = "תוספות לכריך"
    sent = {k: opened[k] for k in EXTRAS} | {"max_select": 1}
    product_options.update_group(
        group, ProductOptionGroupIn(**sent, seen={k: opened[k] for k in EXTRAS})
    )
    assert (group.name, group.max_select) == ("תוספות לכריך", 1)


def _routine(held, seen, **change):
    place = SimpleNamespace(rescue_schedule=held)
    session = SimpleNamespace(refresh=lambda row, with_for_update: None)
    body = RescueScheduleEditIn(**{**ROUTINE, **change}, seen=seen)
    return routine_writes._keep_newer(session, place, body)


def test_a_routine_is_merged_as_a_whole():
    held = {**ROUTINE, "price_agorot": 2000, "skip_dates": []}
    merged = _routine(held, ROUTINE, qty=6)
    assert (merged.price_agorot, merged.qty) == (2000, 6)
    day = {"weekday": 1, "pickup_start": "10:00", "pickup_end": "11:00", "qty": 2}
    kept = _routine({**held, "day_hours": [day]}, ROUTINE, cancel_minutes=30)
    assert (kept.day_hours[0].qty, kept.cancel_minutes) == (2, 30)


@pytest.mark.parametrize(
    ("held", "seen"),
    [
        (None, ROUTINE),  # stopped in the other window
        ({**ROUTINE, "qty": 9}, NO_ROUTINE),  # set up in the other window
        ({**ROUTINE, "qty": 9}, ROUTINE),
    ],
)
def test_a_routine_changed_on_both_sides_is_refused(held, seen):
    with pytest.raises(HTTPException) as refused:
        _routine(held, seen, qty=6)
    assert refused.value.status_code == 409


def test_a_first_routine_saves():
    assert _routine(None, NO_ROUTINE, qty=6).qty == 6
