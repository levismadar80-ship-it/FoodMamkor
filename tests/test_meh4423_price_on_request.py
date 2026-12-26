"""MEH-4423 (business-types audit item 4) — «מחיר בפנייה» on workshops and events.

A workshop or an event whose price is set per request (a made-to-order cake
workshop, a private tasting) used to read «חינם». `price_on_request` says so:
the price is then empty and the public reads carry the flag. A sign-up for it
is still counted as a sign-up (the monthly numbers say «הרשמות»), with no amount,
like a free one: billing_ledger.py is untouched (it is in the mutation set).
"""

from datetime import date

import pytest
from sqlalchemy.exc import IntegrityError

from app.models.billing import BillableEvent
from app.models.models import Event, Experience
from tests.conftest import auth_header, make_user
from test_meh2763_registrations import _event, _experience, _owner, _signup


@pytest.fixture(autouse=True)
def _no_ai(monkeypatch):
    import app.services.experience_writes as exr

    monkeypatch.setattr(
        exr, "validate_experience", lambda payload: {"status": "APPROVED"}
    )


def _event_body(**kw):
    return {
        "title": "טעימות יין פרטיות במשק",
        "event_date": date(2099, 1, 1).isoformat(),
        "category": "טעימות",
        "city": "חדרה",
    } | kw


def _experience_body(**kw):
    return {
        "title": "סדנת עוגות בהזמנה אישית",
        "description": "סדנה פרטית לעיצוב עוגה לפי בקשה, בקבוצה קטנה במטבח שלנו",
        "event_date": date(2099, 1, 1).isoformat(),
        "location_type": "public",
        "city": "חדרה",
    } | kw


# ---------- events ----------


class TestEvent:
    def test_create_with_price_on_request_clears_the_price(self, client, db):
        owner = _owner(db)
        r = client.post(
            "/events",
            json=_event_body(price_on_request=True, price=120),
            headers=auth_header(owner),
        )
        assert r.status_code == 201, r.text
        assert (r.json()["price_on_request"], r.json()["price"]) == (True, 0)
        ev = db.get(Event, r.json()["id"])
        assert (ev.price_on_request, ev.price) == (True, 0)

    def test_default_stays_free_and_not_on_request(self, client, db):
        owner = _owner(db)
        r = client.post("/events", json=_event_body(), headers=auth_header(owner))
        assert r.status_code == 201, r.text
        assert (r.json()["price_on_request"], r.json()["price"]) == (False, 0)

    def test_update_round_trip(self, client, db):
        owner = _owner(db)
        h = auth_header(owner)
        created = client.post("/events", json=_event_body(price=50), headers=h).json()
        r = client.put(
            f"/events/{created['id']}", json={"price_on_request": True}, headers=h
        )
        assert r.status_code == 200, r.text
        assert (r.json()["price_on_request"], r.json()["price"]) == (True, 0)
        # A fixed price again, without naming the flag, turns it off.
        r = client.put(f"/events/{created['id']}", json={"price": 80}, headers=h)
        assert (r.json()["price_on_request"], r.json()["price"]) == (False, 80)

    def test_public_read_carries_the_flag(self, client, db):
        owner = _owner(db)
        ev = _event(db, owner, price_on_request=True)
        r = client.get(f"/events/{ev.id}")
        assert r.status_code == 200, r.text
        assert r.json()["price_on_request"] is True

    def test_stranger_cannot_set_it(self, client, db):
        owner = _owner(db)
        other = _owner(db)
        ev = _event(db, owner)
        r = client.put(
            f"/events/{ev.id}",
            json={"price_on_request": True},
            headers=auth_header(other),
        )
        assert r.status_code == 404
        db.refresh(ev)
        assert ev.price_on_request is False

    def test_signup_is_still_counted_as_a_signup(self, client, db):
        owner = _owner(db, email="owner@example.com")
        ev = _event(db, owner, price_on_request=True)
        r = client.post(f"/events/{ev.id}/registrations", json=_signup())
        assert r.status_code == 201, r.text
        rows = db.query(BillableEvent).all()
        # Counted like a free sign-up: a row, with no amount and no fee.
        assert [(b.base_amount_agorot, b.fee_agorot) for b in rows] == [(0, 0)]

    def test_negative_price_on_a_flagged_row_is_422_not_500(self, client, db):
        owner = _owner(db)
        ev = _event(db, owner, price_on_request=True)
        r = client.put(
            f"/events/{ev.id}", json={"price": -5}, headers=auth_header(owner)
        )
        assert r.status_code == 422, r.text
        assert "מחיר" in r.text
        db.refresh(ev)
        assert (ev.price_on_request, ev.price) == (True, 0)

    def test_negative_price_on_create_is_422(self, client, db):
        owner = _owner(db)
        r = client.post(
            "/events", json=_event_body(price=-1), headers=auth_header(owner)
        )
        assert r.status_code == 422, r.text


    def test_db_refuses_a_price_with_the_flag(self, db):
        owner = _owner(db)
        with pytest.raises(IntegrityError):
            _event(db, owner, price_on_request=True, price=40)
        db.rollback()


# ---------- experiences ----------


class TestExperience:
    def test_create_with_price_on_request_clears_the_price(self, client, db):
        host = _owner(db, email="host@example.com")
        r = client.post(
            "/experiences",
            json=_experience_body(price_on_request=True, price_per_person="150"),
            headers=auth_header(host),
        )
        assert r.status_code == 201, r.text
        out = r.json()
        assert (out["price_on_request"], out["price_per_person"]) == (True, None)
        ex = db.get(Experience, out["id"])
        assert (ex.price_on_request, ex.price_per_person) == (True, None)

    def test_update_round_trip(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host, price_per_person=90)
        h = auth_header(host)
        r = client.put(
            f"/experiences/{ex.id}", json={"price_on_request": True}, headers=h
        )
        assert r.status_code == 200, r.text
        assert (r.json()["price_on_request"], r.json()["price_per_person"]) == (
            True,
            None,
        )
        r = client.put(
            f"/experiences/{ex.id}", json={"price_per_person": "70"}, headers=h
        )
        assert r.json()["price_on_request"] is False
        assert float(r.json()["price_per_person"]) == 70

    def test_public_list_and_detail_carry_the_flag(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host, price_on_request=True)
        detail = client.get(f"/experiences/{ex.id}")
        assert detail.status_code == 200, detail.text
        assert detail.json()["price_on_request"] is True
        rows = client.get("/experiences").json()
        rows = rows.get("items", rows) if isinstance(rows, dict) else rows
        assert [x["price_on_request"] for x in rows if x["id"] == str(ex.id)] == [True]

    def test_stranger_cannot_set_it(self, client, db):
        host = _owner(db, email="host@example.com")
        other = _owner(db, email="other@example.com")
        ex = _experience(db, host)
        r = client.put(
            f"/experiences/{ex.id}",
            json={"price_on_request": True},
            headers=auth_header(other),
        )
        assert r.status_code == 404
        db.refresh(ex)
        assert ex.price_on_request is False

    def test_signup_is_still_counted_as_a_signup(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host, price_on_request=True)
        r = client.post(f"/experiences/{ex.id}/registrations", json=_signup())
        assert r.status_code == 201, r.text
        rows = db.query(BillableEvent).all()
        assert [(b.base_amount_agorot, b.fee_agorot) for b in rows] == [(0, 0)]

    def test_negative_price_on_a_flagged_row_is_422_not_500(self, client, db):
        host = _owner(db, email="host@example.com")
        ex = _experience(db, host, price_on_request=True)
        r = client.put(
            f"/experiences/{ex.id}",
            json={"price_per_person": "-5"},
            headers=auth_header(host),
        )
        assert r.status_code == 422, r.text
        assert "מחיר" in r.text
        db.refresh(ex)
        assert (ex.price_on_request, ex.price_per_person) == (True, None)

    def test_negative_price_on_create_is_422(self, client, db):
        host = _owner(db, email="host@example.com")
        r = client.post(
            "/experiences",
            json=_experience_body(price_per_person="-1"),
            headers=auth_header(host),
        )
        assert r.status_code == 422, r.text


    def test_db_refuses_a_price_with_the_flag(self, db):
        host = _owner(db, email="host@example.com")
        with pytest.raises(IntegrityError):
            _experience(db, host, price_on_request=True, price_per_person=40)
        db.rollback()


# ---------- what an AI reads: the moderation prompt and the MCP tools ----------


def test_moderation_prompt_does_not_call_it_free():
    from app.services import experience_moderation as mod

    on_request = "\n".join(mod._build_prompt({"price_on_request": True}))
    free = "\n".join(mod._build_prompt({}))
    assert "מחיר בפנייה" in on_request and "חינם" not in on_request
    assert "חינם" in free  # control: an empty price is still free


def test_mcp_event_on_request_has_no_zero_price(client, db):
    from test_meh2109_mcp_activities import _business, _event, _ok

    biz = _business(db, "יקב הגליל", "galil-winery")
    _event(db, biz, "טעימות פרטיות", price_on_request=True)
    _event(db, biz, "שוק חורף")
    rows = {
        e["title"]: (e["price_ils"], e["price_on_request"])
        for e in _ok(client, "search_events")["results"]
    }
    assert rows == {"טעימות פרטיות": (None, True), "שוק חורף": (0, False)}


def test_live_check_hands_the_flag_to_the_model(client, db, monkeypatch):
    """The form's live check (/experiences/validate) must not read «חינם»."""
    import app.routers.experiences as exr
    from app.services import experience_moderation as mod

    seen: list[dict] = []
    monkeypatch.setattr(
        exr,
        "validate_experience",
        lambda payload: seen.append(payload) or {"status": "APPROVED"},
    )
    r = client.post(
        "/experiences/validate",
        json={"title": "סדנת עוגות בהזמנה", "price_on_request": True},
        headers=auth_header(make_user(db, email="host@example.com")),
    )
    assert r.status_code == 200, r.text
    assert seen[0]["price_on_request"] is True
    prompt = "\n".join(mod._build_prompt(seen[0]))
    assert "מחיר בפנייה" in prompt and "חינם" not in prompt


def test_mcp_experience_on_request_says_so(client, db):
    """A workshop priced on request: the agent gets the flag, not a free price."""
    from test_meh2109_mcp_activities import _business, _experience, _host, _ok

    host = _host(db, _business(db, "מטבח הגליל", "galil-kitchen"), "h1@example.com")
    from datetime import timedelta

    from app.models.events import Experience
    from app.utils.clock import israel_today

    db.add(
        Experience(
            host_user_id=host.id,
            title="סדנה בפנייה",
            description="סדנה בבית העסק",
            category="בישול",
            status="approved",
            city="חיפה",
            event_date=israel_today() + timedelta(days=5),
            is_active=True,
            price_per_person=None,
            price_on_request=True,
        )
    )
    db.commit()
    _experience(db, host, "סדנת פסטה")
    rows = {
        e["title"]: (e["price_per_person_ils"], e["price_on_request"])
        for e in _ok(client, "search_experiences")["results"]
    }
    assert rows == {"סדנה בפנייה": (None, True), "סדנת פסטה": (120.0, False)}
