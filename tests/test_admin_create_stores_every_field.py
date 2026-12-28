"""«הוספת בית עסק» stores everything the admin typed.

Found 25/12/2026 by filling the form on a local copy and reading it back: the
opening hours, the founding year, the vegan / vegetarian / gluten answers, the
editor's pick with its reason and the licence date were all sent, answered 201
and dropped. Most were missing from ProducerAdminCreate, and `is_recommended`
was in it but never copied to the row.
"""

from datetime import timedelta

from app.models import Producer
from app.utils.clock import israel_today
from conftest import auth_header, make_user

URL = "/admin/producers"


def _typed() -> dict:
    later = (israel_today() + timedelta(days=60)).isoformat()
    return {
        "opening_hours": "Sun 09:00-17:00, Tue 09:00-13:00",
        "established_year": 1999,
        "vegan_scope": "some",
        "vegetarian_scope": "all",
        "gluten_free_facility": "dedicated",
        "lactose_free_facility": "shared",
        "is_recommended": True,
        "recommended_note": "הלחם הטוב באזור",
        "license_expires_at": later,
        "in_season_until": later,
        "google_place_id": "ChIJTest_123",
        "owner_photo_url": "https://res.cloudinary.com/demo/image/upload/a.jpg",
        "availability_state": "on_vacation",
        "vacation_until": later,
    }


def _create(client, db, body):
    admin = auth_header(make_user(db, role="admin"))
    return client.post(
        URL,
        json={"name": "בדיקת שמירה", "city": "חיפה", "by_arrangement": True, **body},
        headers=admin,
    )


def test_every_answer_of_the_create_form_is_stored(client, db):
    resp = _create(client, db, _typed())
    assert resp.status_code == 201, resp.text
    row = db.get(Producer, resp.json()["id"])
    stored = {k: getattr(row, k) for k in _typed()}
    stored = {
        k: v.isoformat() if hasattr(v, "isoformat") else v for k, v in stored.items()
    }
    assert stored == _typed()
    # The pick carries its date, or it never reaches the yearly review list.
    assert row.recommended_at is not None


def test_a_create_that_names_none_of_them_keeps_the_defaults(client, db):
    resp = _create(client, db, {"is_recommended": False, "recommended_note": None})
    assert resp.status_code == 201, resp.text
    row = db.get(Producer, resp.json()["id"])
    assert (row.vegan_scope, row.availability_state) == ("unknown", "accepting_orders")
    assert row.recommended_at is None


def test_create_checks_them_as_the_edit_does(client, db):
    for bad in (
        {"established_year": 1200},
        {"vegan_scope": "maybe"},
        {"google_place_id": "https://maps.google.com/x"},
        {"availability_state": "on_vacation", "vacation_until": "2020-01-01"},
    ):
        assert _create(client, db, bad).status_code == 422, bad
