"""One person joined; then the owner edits, one field at a time (Refs MEH-4467).

For an event, a workshop (one date, several dates, weekly, a course), a surprise
bag, a group buy and an on-site order, every field of the owner's edit schema has
one row below, and the row says which of three things happens to her:

    REFUSED    4xx, and nothing changed: not the item, not her place;
    TOLD       saved, and a message about it goes to her;
    "<reason>" saved, she hears nothing, and why that is fine for her.

The fields come from the Pydantic schema, so a new field without a row fails.
After every edit she still holds what she had, or was told that it is off.
The copy and the edge cases are in test_meh3227, 3310, 3441, 3898, 3597 and 3610.
"""

# ruff: noqa: F811 — fixtures reused from other test files are injected by name.

from dataclasses import dataclass, field
from datetime import time, timedelta
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import inspect

import app.routers.experiences as experiences_router
import app.services.email as email_module
from app.models.models import GroupBuyCommit, ProducerLocation, RescueOrder
from app.models.product_orders import ProductOrderItem, ProductOrderNotification
from app.schemas.catalog import ProducerLocationUpdate
from app.schemas.events import EventUpdate
from app.schemas.experiences import ExperienceUpdate
from app.schemas.group_buys_requests import GroupBuySettingsUpdate, GroupBuyStatusUpdate
from app.schemas.product_order_buy import ConfirmIn, ProposeChangeIn
from app.schemas.rescue import RescueTypicalItemsIn
from app.schemas.rescue_schedule import RescueScheduleEditIn
from app.schemas.seen import SeenMixin
from app.utils.clock import israel_today, utc_now
from tests._test_group_buys_api__common import _make_group_buy
from tests._test_meh3263_order_route__common import (  # noqa: F401
    Shop,
    flag_on,
    slot_of,
    stored_order,
)
from tests.conftest import auth_header, make_user
from tests.test_meh3227_delist_cascade import _business, _event, _experience, _signup
from tests.test_rescue import _seed_offer, rescue_on, shop  # noqa: F401

REFUSED, TOLD = "refused", "told"
HER = "dana@joined.example.com"
D1, D2, D3 = (israel_today() + timedelta(days=n) for n in (7, 14, 21))
GONE = ("cancelled", "declined", "expired")
BUYER_NOTICES = ("confirmed", "change_proposed", "closed")

SAME_VISIT = "text or picture only: the day, the hour and the place stay"
PIN = "the map pin; every message to her gives the place in words"
NEW_PEOPLE = "decides who else may still join; her place is already taken"
SAME_START = "she still comes at the hour she was given"
SHOP_PAGE = "read by visitors choosing where to buy; her bag or order has its own hours"


def _at(day, hour="10:00"):
    return {"date": day.isoformat(), "time": hour}


# ---------- the tables ----------
# field → (new value, what happens to her[, what is sent with it])

VISIT = {  # an event and a workshop alike
    "title": ("יום פתוח בחווה", SAME_VISIT),
    "description": ("סיור בין העצים וטעימות מהיבול של העונה", SAME_VISIT),
    "image_url": (None, SAME_VISIT),
    "event_date": (D2.isoformat(), TOLD),
    "event_time": ("16:00", TOLD),
    "city": ("חיפה", TOLD),
    "lat": (32.5, PIN),
    "lng": (34.9, PIN),
    "price_on_request": (True, "takes the price off the page and asks no new one"),
    "max_participants": (1, REFUSED),  # she signed up two people
    "participants_count": (3, NEW_PEOPLE),
    "registration_method": ("whatsapp", TOLD),
    "registration_url": ("https://example.com/r", NEW_PEOPLE),
    "is_active": (False, TOLD),
}
EVENT = VISIT | {
    "category": ("קטיף", SAME_VISIT),
    "end_time": ("21:00", SAME_START),
    "location": ("רחוב הזית 4", TOLD),
    "price": (90, TOLD),
}
WORKSHOP = VISIT | {
    "category": ("בישול", SAME_VISIT),
    "duration_minutes": (180, SAME_START),
    "location_type": ("public", "says what kind of place it is; the address stays"),
    "address": ("רחוב הזית 4", TOLD),
    "min_participants": (2, "shown on the page; nothing is called off by it"),
    "price_per_person": (90, TOLD),
    "requirements": ("כדאי להביא סינר", SAME_VISIT),
    "included": ("כל חומרי הגלם", SAME_VISIT),
    "allergens": (["gluten"], "on the page only; a group buy's email is not here yet"),
    "is_recurring": (True, REFUSED),  # her date must be on the list first
    "by_arrangement": (True, REFUSED),  # the same
    "recurring_schedule": ("בכל יום שלישי", "read only on a weekly workshop"),
    "sessions": ([_at(D2)], "dates sent for a one-date workshop are dropped"),
    "course_meetings": ([_at(D2), _at(D3)], TOLD),
    "cancels_people": (0, "the owner's yes to a number she was shown, not a detail"),
}
# The other shapes of a workshop: only what the shape can change.
PER_SHAPE = ("max_participants", "registration_method", "is_active", "event_date")
SHARED = {name: VISIT[name] for name in (*PER_SHAPE, "event_time")}
OWN_DATE = "her sign-up carries its own date from the list (MEH-3441)"
# The owner was shown how many people the save cancels, and agreed.
AGREED = {"cancels_people": 2}
DATES = SHARED | {
    "event_date": (D2.isoformat(), OWN_DATE),
    "event_time": ("16:00", OWN_DATE),
    "is_recurring": (False, TOLD, AGREED),
    "by_arrangement": (True, OWN_DATE),
    "recurring_schedule": ("בכל יום שלישי", OWN_DATE),
    "sessions": ([_at(D2)], TOLD, AGREED),
    "course_meetings": ([_at(D2), _at(D3)], REFUSED),
    "participants_count": (3, REFUSED),  # counted per date (MEH-4799)
}
WEEKLY = SHARED | {
    "is_recurring": (False, TOLD),
    "by_arrangement": (True, TOLD),
    "recurring_schedule": ("בכל יום שלישי", TOLD),
    "sessions": ([_at(D2)], "dates for new people; an undated sign-up stands"),
    "course_meetings": ([_at(D2), _at(D3)], REFUSED),
}
FIRST_MEETING = "a course keeps the date of its first meeting (MEH-3898)"
COURSE = SHARED | {
    "event_date": (D2.isoformat(), FIRST_MEETING),
    "event_time": ("16:00", FIRST_MEETING),
    "is_recurring": (True, REFUSED),
    "by_arrangement": (True, REFUSED),
    "course_meetings": ([], TOLD),
}

OPENS, CLOSES = f"{D2}T10:00:00Z", f"{D2}T12:00:00Z"
GROUP = {
    "max_participants": (2, REFUSED),  # three people are in
    "max_units": (2, REFUSED),  # she ordered three
    "outside_participants": (0, TOLD),  # the group drops below its goal
    "outside_units": (4, NEW_PEOPLE),
    "joins_open": (False, NEW_PEOPLE),
    "pickup_starts_at": (OPENS, TOLD, {"pickup_ends_at": CLOSES}),
    "pickup_ends_at": (CLOSES, TOLD, {"pickup_starts_at": OPENS}),
    "allergens": (["tree_nuts"], TOLD),
    "pickup_location_id": ("<another branch>", TOLD),
}
GROUP_STATUS = {
    "status": ("cancelled", TOLD),
    "expected_status": ("open", REFUSED, {"status": "cancelled"}),  # it is funded
}

PLACE = {
    "kind": ("pickup", REFUSED),  # the main address is a branch
    "label": ("הסניף בכרמל", "a name beside the same address"),
    "city": ("נשר", TOLD),
    "address": ("רחוב הזית 4", TOLD),
    "lat": (32.5, PIN),
    "lng": (34.9, PIN),
    "opening_hours": ("א׳-ה׳ 08:00-14:00", SHOP_PAGE),
    "phone": ("0501234567", SHOP_PAGE),
    "is_primary": (False, REFUSED),
    "location_precision": ("approximate", "her email already gave her the street"),
    "pickup_days": (["ראשון"], SHOP_PAGE),
    "order_cutoff_day": ("שני", SHOP_PAGE, {"order_cutoff_time": "12:00"}),
    "order_cutoff_time": ("14:00", SHOP_PAGE, {"order_cutoff_day": "שני"}),
    "pickup_note": ("הכניסה מהחצר", "how to find the door at the same address"),
    "private_pickup_address": ("הדקל 3", "an exact place shows its street to all"),
    "place_features": ([], SHOP_PAGE),
}
ORDER_PLACE = {name: PLACE[name] for name in ("city", "address", "pickup_days")}
# A home business: the site shows the town, a confirmed buyer the private street.
HOME_PLACE = {"private_pickup_address": ("הדקל 3", TOLD)}
STAYS = "changes the routine; a bag already published stays as it is (MEH-3703)"
HOURS = {"pickup_start": "09:00", "pickup_end": "20:30", "cancel_minutes": 30}
MONEY = {"price_agorot": 3900, "value_min_agorot": 5000, "value_max_agorot": 9000}
DAYS = {"weekdays": 1, "day_hours": [], "qty": 2, "paused": True}
ROUTINE = {name: (new, STAYS) for name, new in (HOURS | MONEY | DAYS).items()}
BAG_CONTENTS = {
    "items": (["לחם", "עוגיות"], "examples of a bag whose content is a surprise"),
    "allergens": (["tree_nuts"], TOLD),
}

PROPOSE = {
    "slot_start": ("<another hour>", TOLD),
    "total_agorot": (9900, TOLD),
    "note": ("חסר במלאי", TOLD, {"total_agorot": 5000}),
    "handover_from": ("10:00", TOLD, {"total_agorot": 5000}),
    "handover_to": ("12:00", TOLD, {"total_agorot": 5000, "handover_from": "10:00"}),
}
CONFIRM = {
    "final_total_agorot": (9900, REFUSED),  # a fixed price changes by a proposal
    "handover_from": ("10:00", TOLD),
    "handover_to": ("12:00", TOLD, {"handover_from": "10:00"}),
}


# ---------- one person inside each ----------


@dataclass
class Joined:
    """What the owner edits (`item`), how, and what the person holds (`hers`)."""

    method: str
    url: str
    owner: Any
    item: Any
    hers: Any
    body: dict = field(default_factory=dict)  # sent with every edit
    values: dict = field(default_factory=dict)  # known only once the item exists


def _signed_up(make, path, on=None, **kw):
    def enter(db, _client, _shop):
        producer, owner = _business(db)
        producer.phone = "0501234567"
        item = make(db, producer if path == "events" else owner, **kw)
        # From the same reading of the clock as the tables above: the file can be
        # imported before midnight in Israel and run after it.
        item.event_date = D1
        reg = _signup(db, item, HER)
        reg.party_size = 2
        if on:
            reg.session_date, reg.session_time = on, time(10)
        db.commit()
        return Joined("PUT", f"/{path}/{item.id}", owner, item, reg)

    return enter


def _workshop(**kw):
    kw |= {"event_time": time(10), "price_per_person": 50, "address": "האורן 1"}
    return _signed_up(_experience, "experiences", max_participants=10, **kw)


def _group(route):
    def enter(db, _client, _shop):
        producer, owner = _business(db)
        gb = _make_group_buy(db, producer, status="funded")
        gb.outside_participants, gb.funded_notified_at = 2, utc_now()
        buyer = make_user(db, email=HER)
        row = GroupBuyCommit(group_buy_id=gb.id, user_id=buyer.id, quantity=3)
        other = ProducerLocation(producer_id=producer.id, kind="branch", city="חיפה")
        db.add_all([row, other])
        db.commit()
        joined = Joined("PATCH", f"/group-buys/{gb.id}/{route}", owner, gb, row)
        joined.values["pickup_location_id"] = str(other.id)
        return joined

    return enter


def _bag(url, **body):
    def enter(db, _client, shop):
        offer = _seed_offer(db, shop["location"], qty_left=3)
        buyer = make_user(db, email=HER)
        row = RescueOrder(offer_id=offer.id, user_id=buyer.id, qty=1)
        row.pickup_code = "0001"
        db.add(row)
        db.commit()
        where = f"/producers/me/{url.format(shop['location'].id)}"
        return Joined("PUT", where, shop["owner"], offer, row, body)

    return enter


def _order(action, place=None, **body):
    def enter(db, client, _shop):
        shop = Shop(db)
        buyer = make_user(db, email=HER)
        status = "pending" if action else "confirmed"
        order = stored_order(db, shop, status, user_id=buyer.id)
        main = db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).one()
        for name, value in (place or {}).items():
            setattr(main, name, value)
        db.commit()
        if not action:
            where = f"/producers/me/locations/{main.id}"
            return Joined("PUT", where, shop.owner, main, order)
        where = f"/producers/me/product-orders/{order.id}/{action}"
        joined = Joined("POST", where, shop.owner, order, order, body)
        joined.values["slot_start"] = slot_of(client, shop, nth=3)
        return joined

    return enter


EVENING = {"event_time": time(18), "end_time": time(20), "location": "האורן 1"}
AN_EVENT = _signed_up(_event, "events", max_participants=10, price=50, **EVENING)
ON_DATES = _workshop(on=D1, is_recurring=True, sessions=[_at(D1), _at(D2)])
EVERY_WEEK = _workshop(is_recurring=True, recurring_schedule="בכל יום שישי")
A_COURSE = _workshop(course_meetings=[_at(D1), _at(D2)])
A_ROUTINE = _bag(
    "rescue/locations/{}/schedule",
    **{"weekdays": 127, "pickup_start": "19:00", "pickup_end": "20:00"},
    **{"qty": 4, "price_agorot": 1500},
)
CONTENTS = _bag("rescue/typical-items", items=["לחם"])
AT_HOME = {"location_precision": "approximate", "private_pickup_address": "האורן 7"}

# name → (edit schema, table, how one person gets in)
EDITS: dict[str, tuple[type[BaseModel], dict, Any]] = {
    "event": (EventUpdate, EVENT, AN_EVENT),
    "workshop": (ExperienceUpdate, WORKSHOP, _workshop()),
    "workshop-dates": (ExperienceUpdate, DATES, ON_DATES),
    "workshop-weekly": (ExperienceUpdate, WEEKLY, EVERY_WEEK),
    "workshop-course": (ExperienceUpdate, COURSE, A_COURSE),
    "group": (GroupBuySettingsUpdate, GROUP, _group("settings")),
    "group-status": (GroupBuyStatusUpdate, GROUP_STATUS, _group("status")),
    "bag-place": (ProducerLocationUpdate, PLACE, _bag("locations/{}")),
    "bag-routine": (RescueScheduleEditIn, ROUTINE, A_ROUTINE),
    "bag-contents": (RescueTypicalItemsIn, BAG_CONTENTS, CONTENTS),
    "order-place": (ProducerLocationUpdate, ORDER_PLACE, _order(None)),
    "order-home": (ProducerLocationUpdate, HOME_PLACE, _order(None, AT_HOME)),
    "order-propose": (ProposeChangeIn, PROPOSE, _order("propose-change", note="שינוי")),
    "order-confirm": (ConfirmIn, CONFIRM, _order("confirm")),
}


# ---------- the check ----------


@pytest.fixture
def mails(monkeypatch, flag_on, rescue_on):
    """Every email that leaves the app, at its last step: [(to, subject + text)]."""
    out: list[tuple[str, str]] = []

    def deliver(to, subject, body, *_a, **_kw):
        out.append((to, f"{subject}\n{body}"))
        return "sent"

    monkeypatch.setattr(email_module, "_deliver", deliver)
    approved = {"status": "APPROVED", "reason": None, "suggestion": None}
    monkeypatch.setattr(experiences_router, "validate_experience", lambda _: approved)
    return out


def _columns(row) -> dict:
    names = (c.key for c in inspect(row).mapper.column_attrs)
    return {name: getattr(row, name) for name in names if name != "updated_at"}


def _put_back(db, row, columns):
    for name, value in columns.items():
        if getattr(row, name) != value:
            setattr(row, name, value)
    db.commit()


def _edit(client, db, joined, mails, name, row):
    """One edit through the route, then undone → what is wrong with it, or None."""
    value, outcome, *with_it = row
    body = joined.body | {name: joined.values.get(name, value)}
    for more in with_it:
        body |= more
    notices = db.query(ProductOrderNotification).filter(
        ProductOrderNotification.order_id == joined.hers.id,
        ProductOrderNotification.kind.in_(BUYER_NOTICES),
    )
    item, hers = _columns(joined.item), _columns(joined.hers)
    mails.clear()
    headers = auth_header(joined.owner)
    r = client.request(joined.method, joined.url, json=body, headers=headers)
    db.expire_all()
    told = [s for to, s in mails if to == HER] + [f"order {n.kind}" for n in notices]
    kept = _columns(joined.hers) == hers
    saved = r.status_code == 200
    if outcome == REFUSED:
        same_item = _columns(joined.item) == item
        ok = 400 <= r.status_code < 500 and same_item and kept and not told
    elif outcome == TOLD:
        active = getattr(joined.hers, "status", None) not in GONE
        ok = saved and told and (active or any("בוטל" in s for s in told))
    else:
        ok = saved and kept and not told
    notices.delete()
    _put_back(db, joined.item, item)
    _put_back(db, joined.hers, hers)
    got = f"{r.status_code}, told {told}, her row unchanged: {kept}"
    return None if ok else f"{name}: expected \"{outcome}\", got {got}. {r.text[:160]}"


@pytest.mark.parametrize(
    "schema", {s: s for s, _, _ in EDITS.values()}, ids=lambda s: s.__name__
)
def test_every_field_the_owner_can_edit_has_a_row(schema):
    fields = set(schema.model_fields) - set(SeenMixin.model_fields)
    rows = {name for s, table, _ in EDITS.values() if s is schema for name in table}
    assert fields == rows, (
        f"{schema.__name__} and its table in this file differ in "
        f"{sorted(fields ^ rows)}. For a new field, decide what happens to someone "
        "who already joined: the edit is REFUSED, she is TOLD, or it does not "
        "matter to her (write why). Then add its row."
    )


def _enter(kind, db, client, request):
    shop = request.getfixturevalue("shop") if kind.startswith("bag") else None
    return EDITS[kind][2](db, client, shop)


ALL_ROWS = [(kind, name, row) for kind in EDITS for name, row in EDITS[kind][1].items()]
TOLD_EDITS = [(kind, name) for kind, name, row in ALL_ROWS if row[1] == TOLD]


@pytest.mark.parametrize(("kind", "name"), TOLD_EDITS)
def test_an_edit_that_matters_reaches_her(client, db, mails, request, kind, name):
    joined = _enter(kind, db, client, request)
    problem = _edit(client, db, joined, mails, name, EDITS[kind][1][name])
    assert problem is None, problem


@pytest.mark.parametrize("kind", EDITS)
def test_any_other_edit_is_refused_or_leaves_her_place(
    client, db, mails, request, kind
):
    joined = _enter(kind, db, client, request)
    rows = [(name, row) for name, row in EDITS[kind][1].items() if row[1] != TOLD]
    problems = [_edit(client, db, joined, mails, name, row) for name, row in rows]
    assert not any(problems), "\n".join(p for p in problems if p)


@pytest.mark.parametrize("moved", [False, True], ids=["same-day", "new-day"])
def test_one_edit_is_one_email_with_the_new_and_the_old(
    client, db, mails, request, moved
):
    joined = _enter("event", db, client, request)
    body = {"location": "רחוב הזית 4", "price": 90}
    if moved:
        body["event_date"] = D2.isoformat()
    headers = auth_header(joined.owner)
    assert client.put(joined.url, json=body, headers=headers).status_code == 200
    (text,) = [text for to, text in mails if to == HER]
    for part in ("רחוב הזית 4", "במקום האורן 1", "90 ₪ (במקום 50 ₪)"):
        assert part in text, text
    assert ("המועד החדש" in text) == moved


def test_a_date_that_passed_hears_nothing(client, db, mails, request):
    joined = _enter("workshop-dates", db, client, request)
    joined.hers.session_date = israel_today() - timedelta(days=3)
    db.commit()
    headers = auth_header(joined.owner)
    r = client.put(joined.url, json={"price_per_person": 90}, headers=headers)
    assert r.status_code == 200, r.text
    assert [to for to, _ in mails if to == HER] == []


# ---------- the edges a second reader found (Refs MEH-4467) ----------


def _save(client, mails, owner, url, body, method="PUT") -> list[str]:
    """What she hears from one save."""
    mails.clear()
    r = client.request(method, url, json=body, headers=auth_header(owner))
    assert r.status_code < 300, r.text
    return [text for to, text in mails if to == HER]


def test_a_street_the_site_hides_is_not_in_the_email(client, db, mails, request):
    joined = _enter("order-place", db, client, request)
    joined.item.address, joined.item.city = "רחוב סודי 9", "חיפה"
    joined.item.location_precision = "approximate"
    db.commit()
    where = joined.owner, joined.url
    (text,) = _save(client, mails, *where, {"address": "רחוב סמוי 3"})
    assert "סודי" not in text and "סמוי" not in text
    assert "את הכתובת המעודכנת מקבלים מבית העסק" in text
    shop_now = {"address": "הנמל 1", "city": "עכו", "location_precision": "exact"}
    (text,) = _save(client, mails, *where, shop_now)
    assert "הנמל 1, עכו (במקום חיפה)" in text and "סמוי" not in text


@pytest.mark.parametrize(
    ("kind", "price"), [("event", "price"), ("workshop", "price_per_person")]
)
def test_last_months_guests_do_not_hear_about_the_next_date(
    client, db, mails, request, kind, price
):
    joined = _enter(kind, db, client, request)
    joined.item.event_date = israel_today() - timedelta(days=30)
    db.commit()
    body = {"event_date": D2.isoformat(), price: 90}
    assert _save(client, mails, joined.owner, joined.url, body) == []


@pytest.mark.parametrize("door", ["promote", "add", "admin"])
def test_an_order_at_the_main_place_follows_it(client, db, mails, request, door):
    joined = _enter("order-place", db, client, request)
    pid, owner = joined.item.producer_id, joined.owner
    away = {"city": "אילת", "address": "התמרים 1", "location_precision": "exact"}
    if door == "admin":
        admin = make_user(db, role="admin", email="a@joined.example.com")
        heard = _save(client, mails, admin, f"/admin/producers/{pid}", {"city": "אילת"})
    elif door == "add":
        body = away | {"is_primary": True, "kind": "branch", "label": "אילת"}
        url = "/producers/me/locations"
        heard = _save(client, mails, owner, url, body, "POST")
    else:
        other = ProducerLocation(producer_id=pid, kind="branch", **away)
        db.add(other)
        db.commit()
        url = f"/producers/me/locations/{other.id}"
        heard = _save(client, mails, owner, url, {"is_primary": True})
    (text,) = heard
    assert "אילת" in text


def test_a_pin_the_admin_moves_is_no_news(client, db, mails, request):
    """The save also writes the admin's older address over the owner's."""
    joined = _enter("order-place", db, client, request)
    admin = make_user(db, role="admin", email="a@joined.example.com")
    joined.item.address = "הזית 7"  # typed by the owner in her dashboard
    db.commit()
    url = f"/admin/producers/{joined.item.producer_id}"
    assert _save(client, mails, admin, url, {"lat": 32.1, "lng": 34.9}) == []


def test_only_a_group_that_is_collected_there_hears(client, db, mails, request):
    joined = _enter("group", db, client, request)
    gb = joined.item
    gb.pickup_location_id = joined.values["pickup_location_id"]
    url = f"/producers/me/locations/{gb.pickup_location_id}"
    db.commit()
    assert len(_save(client, mails, joined.owner, url, {"address": "הזית 1"})) == 1
    gb.status = "fulfilled"  # and nobody wrote when it was collected
    db.commit()
    assert _save(client, mails, joined.owner, url, {"address": "הזית 2"}) == []
    gb.status, gb.delivery_note = "funded", "משלוח עד הבית"
    gb.pickup_note = gb.fulfillment_note = None
    db.commit()
    assert _save(client, mails, joined.owner, url, {"address": "הזית 3"}) == []


def test_several_things_at_one_place_are_one_email(client, db, mails, request):
    joined = _enter("bag-place", db, client, request)
    point = db.get(ProducerLocation, joined.item.producer_location_id)
    second = _seed_offer(db, point, qty_left=3, item_name="לחם")
    row = RescueOrder(offer_id=second.id, user_id=joined.hers.user_id, qty=1)
    row.pickup_code = "0002"
    db.add(row)
    db.commit()
    heard = _save(client, mails, joined.owner, joined.url, {"address": "הזית 1"})
    assert len(heard) == 1


def test_a_bag_and_an_order_at_one_place_read_as_two(client, db, mails, request):
    joined = _enter("order-place", db, client, request)
    offer = _seed_offer(db, joined.item, qty_left=3, item_name="לחם")
    row = RescueOrder(offer_id=offer.id, user_id=joined.hers.user_id, qty=1)
    row.pickup_code = "0003"
    db.add(row)
    db.commit()
    (text,) = _save(client, mails, joined.owner, joined.url, {"address": "הזית 1"})
    assert "מקום האיסוף של הסל ששריינתם ושל ההזמנה שלכם" in text


def test_a_groups_place_and_allergens_are_one_email(client, db, mails, request):
    joined = _enter("group", db, client, request)
    body = joined.values | {"allergens": ["tree_nuts"]}
    (text,) = _save(client, mails, joined.owner, joined.url, body, "PATCH")
    assert "האלרגנים" in text and "מקום האיסוף החדש" in text


def test_a_weekly_workshop_tells_its_new_hour_after_the_first_date(
    client, db, mails, request
):
    joined = _enter("workshop-weekly", db, client, request)
    joined.item.event_date = israel_today() - timedelta(days=30)
    db.commit()
    where = joined.owner, joined.url
    (text,) = _save(client, mails, *where, {"event_time": "16:00"})
    assert "16:00 (במקום 10:00)" in text
    joined.item.recurring_schedule = None
    db.commit()
    once = {"is_recurring": False, "event_date": D2.isoformat()}
    (text,) = _save(client, mails, *where, once)
    assert "במקום מפגש קבוע" in text


def test_a_price_reads_as_the_site_writes_it(client, db, mails, request):
    joined = _enter("workshop", db, client, request)
    where = joined.owner, joined.url
    (text,) = _save(client, mails, *where, {"price_per_person": 90})
    assert "90 ₪ (במקום 50 ₪)" in text


# ---------- a product's allergens (Refs MEH-4467) ----------


def _holders_of_bread(db):
    """Dana reserved a bag of one listed item, the bread; Noa ordered it."""
    shop = Shop(db)
    main = db.query(ProducerLocation).filter_by(producer_id=shop.producer.id).one()
    bag = _seed_offer(db, main, qty_left=3)
    bag.item_name, bag.product_id = "חלה", shop.bread.id
    dana = make_user(db, email=HER)
    row = RescueOrder(offer_id=bag.id, user_id=dana.id, qty=1)
    row.pickup_code = "0001"
    noa = make_user(db, email="noa@ordered.example.com")
    order = stored_order(db, shop, "confirmed", user_id=noa.id)
    line = {"name": "חלה", "unit_price_agorot": 2800, "qty": 1}
    db.add_all(
        [row, ProductOrderItem(order_id=order.id, product_id=shop.bread.id, **line)]
    )
    db.commit()
    return shop, f"/producers/me/products/{shop.bread.id}"


@pytest.mark.parametrize(
    "body",
    [{"allergens": ["sesame"]}, {"may_contain": ["tree_nuts"]}],
    ids=["contains", "may-contain"],
)
def test_a_products_allergens_reach_who_holds_it(client, db, mails, body):
    shop, url = _holders_of_bread(db)
    _save(client, mails, shop.owner, url, body)
    told = {to for to, text in mails if "האלרגנים" in text and "חלה" in text}
    assert told == {HER, "noa@ordered.example.com"}


def test_another_edit_of_the_product_tells_nobody(client, db, mails):
    shop, url = _holders_of_bread(db)
    _save(client, mails, shop.owner, url, {"description": "חלה מתוקה"})
    _save(client, mails, shop.owner, url, {"allergens": None})  # none before either
    assert mails == []
