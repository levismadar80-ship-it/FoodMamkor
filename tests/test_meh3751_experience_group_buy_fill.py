"""MEH-3751 follow-up (04/12) — form=experience and form=group_buy on the
shared fill engine (MEH-3740).

An owner pastes a post about a workshop or a group buy and gets a draft of
that form. Each is a new field map only: the same route, no save, a category
only from the closed set, a number only when the post writes it beside its
unit. The model is never called: each test patches the client.
"""

import json
import uuid
from datetime import date
from types import SimpleNamespace

from app.models import Experience
from app.models.models import City
from app.models.models import GroupBuy
from app.routers import form_fill
from app.schemas.experiences import EXPERIENCE_CATEGORIES
from app.services import form_filler
from tests.conftest import auth_header, make_producer, make_user

TODAY = date(2026, 11, 24)  # a Tuesday
WORKSHOP = (
    "סדנת לחם מחמצת במטבח שלנו! יום שישי 27.11 בשעה 9:00, 3 שעות של אפייה. "
    "רחוב הזית 4, זכרון יעקב. 180 ש״ח לאדם, עד 8 משתתפים. להביא סינר."
)
GROUP = (
    "קנייה קבוצתית של שמן זית מהמסיק! מחיר רגיל 90 ש״ח לבקבוק, בקבוצה 70 ש״ח. "
    "יוצאים לדרך מ-10 משתתפים, עד 40 משתתפים. ההרשמה עד יום חמישי 26.11 בשעה 20:00. "
    "איסוף מהמשק בזכרון יעקב."
)


def _experience(**over):
    base = {
        "title": "סדנת לחם מחמצת",
        "description": "סדנת אפייה של לחם מחמצת במטבח.",
        "category": "בישול",
        "event_date": "2026-11-27",
        "event_time": "09:00",
        "duration_minutes": 180,
        "city": "זכרון יעקב",
        "address": "רחוב הזית 4",
        "price_per_person": 180,
        "max_participants": 8,
        "requirements": "להביא סינר",
        "included": None,
    }
    base.update(over)
    return base


def _group(**over):
    base = {
        "title": "שמן זית מהמסיק",
        "description": "שמן זית מהמסיק במחיר קבוצתי.",
        "product_name": "שמן זית",
        "unit": "בקבוק",
        "price_per_unit_regular": 90,
        "price_per_unit_group": 70,
        "min_participants": 10,
        "max_participants": 40,
        "deadline_date": "2026-11-26",
        "deadline_time": "20:00",
        "city": "זכרון יעקב",
        "pickup_note": "איסוף מהמשק",
        "delivery_note": None,
    }
    base.update(over)
    return base


def _draft(form, data, source):
    return form_filler.form_to_draft(form_filler.load_map(form), data, source, {})


def _patch(monkeypatch, answer):
    class _C:
        class messages:
            @staticmethod
            def create(**_kwargs):
                return SimpleNamespace(
                    content=[SimpleNamespace(type="text", text=json.dumps(answer))],
                    stop_reason="end_turn",
                )

    monkeypatch.setattr(form_filler, "_get_client", lambda: _C())
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)


def _owner(db):
    producer = make_producer(db)
    user = make_user(db, role="producer", email=f"o{uuid.uuid4().hex[:8]}@example.com")
    user.producer_id = producer.id
    user.is_producer = True
    db.commit()
    db.refresh(user)
    return user


def test_both_are_maps_on_the_same_route():
    assert {"experience", "group_buy"} <= set(form_filler.forms())
    assert {r.path for r in form_fill.router.routes} == {
        "/producers/me/ai-fill/{form}",
        "/admin/producers/{producer_id}/ai-fill/{form}",  # the admin's twin
        # a post's photo to its text, for any form (04/12)
        "/producers/me/ai-fill-image",
        "/admin/producers/{producer_id}/ai-fill-image",
        "/pricing/ai-fill",  # MEH-4124: the public pricing calculator
        "/pricing/ai-fill-image",
    }
    for form in ("experience", "group_buy"):
        fmap = form_filler.load_map(form)
        ai = [f["key"] for f in fmap["fields"] if f["ai"]]
        assert form_filler.schema(fmap)["required"] == ai


def test_the_experience_category_set_is_the_schema_set():
    field = next(
        f
        for f in form_filler.load_map("experience")["fields"]
        if f["key"] == "category"
    )
    assert set(field["values"]) == EXPERIENCE_CATEGORIES


def test_the_owner_picks_the_location_type_and_the_minimum():
    """MEH-2013: «סוג מיקום» is never preselected; the minimum to open is
    too easy to read as the maximum. Config shape: the map is data, read as
    such (testing.md MEH-3531)."""
    keys = {f["key"] for f in form_filler.load_map("experience")["fields"]}
    assert "location_type" not in keys
    assert "min_participants" not in keys


def test_a_full_workshop_post_drafts_every_field(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    assert _draft("experience", _experience(), WORKSHOP) == _experience()


def test_a_workshop_category_outside_the_set_is_dropped(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    assert (
        _draft("experience", _experience(category="שוק"), WORKSHOP)["category"] is None
    )


def test_a_duration_counts_in_minutes_or_in_hours(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    d = lambda v, src: _draft("experience", _experience(duration_minutes=v), src)  # noqa: E731
    assert d(120, "סדנה של שעתיים")["duration_minutes"] == 120
    assert d(90, "סדנה של 90 דקות")["duration_minutes"] == 90
    assert d(180, "סדנה בשעה 9")["duration_minutes"] is None  # a clock time
    assert d(10, "סדנה של 10 דקות")["duration_minutes"] is None  # under 15


def test_a_workshop_number_the_post_does_not_write_is_dropped(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    draft = _draft(
        "experience", _experience(price_per_person=150, max_participants=12), WORKSHOP
    )
    assert (draft["price_per_person"], draft["max_participants"]) == (None, None)
    # «8 משתתפים» does not back a price of 8, nor «180 ש״ח» a count of 180.
    draft = _draft(
        "experience", _experience(price_per_person=8, max_participants=180), WORKSHOP
    )
    assert (draft["price_per_person"], draft["max_participants"]) == (None, None)


def test_a_full_group_buy_post_drafts_every_field(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    assert _draft("group_buy", _group(), GROUP) == _group()


def test_group_prices_and_counts_count_only_beside_their_unit(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    draft = _draft(
        "group_buy",
        _group(price_per_unit_regular=40, price_per_unit_group=10, min_participants=70),
        GROUP,
    )
    assert draft["price_per_unit_regular"] is None  # 40 is people
    assert draft["price_per_unit_group"] is None  # 10 is people
    assert draft["min_participants"] is None  # 70 is shekels
    assert (
        _draft("group_buy", _group(min_participants=1), "מ-1 משתתפים")[
            "min_participants"
        ]
        is None
    )


def test_a_past_deadline_or_an_unwritten_hour_is_dropped(monkeypatch):
    monkeypatch.setattr(form_filler, "israel_today", lambda: TODAY)
    past = _draft("group_buy", _group(deadline_date="2026-11-20"), "הרשמה עד 20.11")
    assert past["deadline_date"] is None
    bare = _draft("group_buy", _group(deadline_time="18:00"), GROUP)
    assert bare["deadline_time"] is None


def test_the_route_returns_drafts_and_saves_nothing(client, db, monkeypatch):
    user = _owner(db)
    _patch(monkeypatch, _experience())
    r = client.post(
        "/producers/me/ai-fill/experience",
        json={"text": WORKSHOP},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    assert r.json()["draft"]["duration_minutes"] == 180
    _patch(monkeypatch, _group())
    r = client.post(
        "/producers/me/ai-fill/group_buy",
        json={"text": GROUP},
        headers=auth_header(user),
    )
    assert r.status_code == 200, r.text
    assert r.json()["draft"]["price_per_unit_group"] == 70
    assert db.query(Experience).count() == 0
    assert db.query(GroupBuy).count() == 0


def test_a_town_off_the_static_list_is_kept_from_the_cities_table(
    client, db, monkeypatch
):
    """The route passes the cities table for both forms, as for delivery.
    «בת שלמה» is not on the static list (checked 04/12), so without the table
    the drafted city is dropped — the first half is the control."""
    user = _owner(db)
    text = "סדנה בבת שלמה ביום שישי"
    for form, answer in (("experience", _experience), ("group_buy", _group)):
        _patch(monkeypatch, answer(city="בת שלמה"))
        r = client.post(
            f"/producers/me/ai-fill/{form}",
            json={"text": text},
            headers=auth_header(user),
        )
        assert r.status_code == 200, r.text
        assert r.json()["draft"]["city"] is None, form
    db.add(City(name_he="בת שלמה"))
    db.commit()
    for form, answer in (("experience", _experience), ("group_buy", _group)):
        _patch(monkeypatch, answer(city="בת שלמה"))
        r = client.post(
            f"/producers/me/ai-fill/{form}",
            json={"text": text},
            headers=auth_header(user),
        )
        assert r.json()["draft"]["city"] == "בת שלמה", form


# --- the admin's route (an event or an experience built for a business) ------

ADMIN_URL = "/admin/producers/{pid}/ai-fill/{form}"


def _admin(db):
    return make_user(db, role="admin", email=f"a{uuid.uuid4().hex[:8]}@example.com")


def test_an_admin_drafts_a_business_event_or_experience(client, db, monkeypatch):
    producer = make_producer(db)
    admin = _admin(db)
    _patch(monkeypatch, _experience())
    r = client.post(
        ADMIN_URL.format(pid=producer.id, form="experience"),
        json={"text": WORKSHOP},
        headers=auth_header(admin),
    )
    assert r.status_code == 200, r.text
    assert r.json()["draft"]["title"] == "סדנת לחם מחמצת"
    assert db.query(Experience).count() == 0


def test_the_admin_route_is_admin_only(client, db, monkeypatch):
    _patch(monkeypatch, _experience())
    owner = _owner(db)
    r = client.post(
        ADMIN_URL.format(pid=owner.producer_id, form="experience"),
        json={"text": WORKSHOP},
        headers=auth_header(owner),
    )
    assert r.status_code == 403, r.text


def test_the_admin_route_takes_only_the_on_behalf_forms_and_a_real_business(
    client, db, monkeypatch
):
    """recipe and order_setup read the caller's own products: here the caller
    is the admin, so they are not offered."""
    _patch(monkeypatch, _experience())
    admin = _admin(db)
    producer = make_producer(db)
    for form in ("recipe", "order_setup", "group_buy", "nope"):
        r = client.post(
            ADMIN_URL.format(pid=producer.id, form=form),
            json={"text": WORKSHOP},
            headers=auth_header(admin),
        )
        assert r.status_code == 404, form
    r = client.post(
        ADMIN_URL.format(pid=uuid.uuid4(), form="event"),
        json={"text": WORKSHOP},
        headers=auth_header(admin),
    )
    assert r.status_code == 404
    assert r.json()["detail"]["code"] == "business_not_found"


def test_the_admin_route_needs_a_login_and_says_when_the_ai_is_off(
    client, db, monkeypatch
):
    """401 without a token (a schema-valid body, so the 401 is the guard's);
    503 with the owner route's words when no draft could be read — an event
    here, the other admin form."""
    producer = make_producer(db)
    url = ADMIN_URL.format(pid=producer.id, form="event")
    r = client.post(url, json={"text": WORKSHOP})
    assert r.status_code == 401, r.text
    monkeypatch.setattr(form_filler, "fill", lambda *_a, **_k: None)
    r = client.post(url, json={"text": WORKSHOP}, headers=auth_header(_admin(db)))
    assert r.status_code == 503, r.text
    assert r.json()["detail"] == form_fill.UNAVAILABLE_DETAIL
