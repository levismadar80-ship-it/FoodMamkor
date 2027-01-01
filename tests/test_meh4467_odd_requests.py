"""MEH-4467: requests the fuzz run of 25/12/2026 turned into a 500.

Each is a request no screen sends and any robot can. The server refuses it
with a 422; before the fix the validator or the database driver raised.
"""

import uuid

import pytest
from pydantic import ValidationError

from app.models.models import City
from tests.conftest import auth_header, make_user


def test_a_page_past_any_real_one_is_refused(client):
    response = client.get(f"/producers/{uuid.uuid4()}/reviews?page={2**62}")
    assert response.status_code == 422, response.text
    assert "מחוץ לטווח" in response.json()["detail"]


def test_a_nul_character_is_refused(client, db):
    response = client.get("/cities/center", params={"name": "\x00"})
    assert response.status_code == 422, response.text
    assert "תו שאי אפשר לשמור" in response.json()["detail"]


def test_another_value_error_still_reaches_the_500_path(client, monkeypatch):
    from app.routers import cities

    def boom(*_args):
        raise ValueError("a real bug")

    monkeypatch.setattr(cities, "city_centroid", boom)
    with pytest.raises(ValueError, match="a real bug"):
        client.get("/cities/center", params={"name": "חיפה"})


def test_a_subclass_that_quotes_the_nul_words_is_not_the_input_s_fault(
    client, monkeypatch
):
    from app.routers import cities

    class ServerFault(ValueError):
        pass

    def boom(*_args):
        raise ServerFault("the input said: cannot contain NUL (0x00)")

    monkeypatch.setattr(cities, "city_centroid", boom)
    with pytest.raises(ServerFault):
        client.get("/cities/center", params={"name": "חיפה"})


@pytest.mark.parametrize("email", [{"a": 1}, True, 7, ["x@example.com"]])
def test_an_email_that_is_not_text_is_a_validation_error(email):
    from app.schemas.experiences import RegistrationCreate
    from app.schemas.recipes_outreach import BusinessSuggestionCreate

    for schema, field in (
        (RegistrationCreate, "email"),
        (BusinessSuggestionCreate, "contact_email"),
        (BusinessSuggestionCreate, "suggester_email"),
    ):
        with pytest.raises(ValidationError) as caught:
            schema.model_validate({field: email})
        assert (field,) in [e["loc"] for e in caught.value.errors()]


def test_a_time_postgres_cannot_hold_is_refused(client, db):
    admin = auth_header(make_user(db, role="admin", email="audit-admin@example.com"))
    response = client.get(
        "/admin/audit-log",
        params={"before": "2000-01-01T00:00:00+16:00"},
        headers=admin,
    )
    assert response.status_code == 422, response.text
    assert "מחוץ לטווח" in response.json()["detail"]


def test_a_blank_stamp_name_is_a_validation_error(client, db):
    admin = auth_header(make_user(db, role="admin", email="stamp-admin@example.com"))
    response = client.post(
        f"/admin/producers/{uuid.uuid4()}/products",
        json={"name": "דבש פרחי בר", "packaging_supervisor": "   "},
        headers=admin,
    )
    assert response.status_code == 422, response.text
    assert "packaging_supervisor" in response.text


# ── the weaknesses of the bug comparison, 27/12/2026 ────────────────────────


@pytest.mark.parametrize("typed", ["%יפה", "חי_ה", "_"])
def test_a_wildcard_typed_in_the_town_search_is_not_one(client, db, typed):
    db.add(City(name_he="חיפה"))
    db.commit()
    found = client.get("/cities", params={"q": typed}).json()
    names = found["cities"] if isinstance(found, dict) else found
    assert (names == ["חיפה"]) is (typed == "_"), names  # «_» alone: nothing typed


@pytest.mark.parametrize("schema", ["ProducerRegister", "ProducerAdminCreate"])
@pytest.mark.parametrize("value", ["NaN", "Infinity", "91"])
def test_a_place_that_is_not_on_earth_is_refused(schema, value):
    from app.schemas import schemas

    with pytest.raises(ValidationError) as caught:
        getattr(schemas, schema).model_validate({"lat": value})
    assert ("lat",) in [e["loc"] for e in caught.value.errors()]


def test_a_workshop_or_an_event_that_is_not_on_earth_is_refused():
    from app.schemas.events import EventCreate, EventUpdate
    from app.schemas.experiences import ExperienceCreate, ExperienceUpdate

    for schema in (ExperienceCreate, ExperienceUpdate, EventCreate, EventUpdate):
        with pytest.raises(ValidationError) as caught:
            schema.model_validate({"lng": "NaN"})
        assert ("lng",) in [e["loc"] for e in caught.value.errors()]


@pytest.mark.parametrize("sent", ["NaN", "-Infinity", "1e999"])
@pytest.mark.parametrize("shape", ['{"lat": %s}', '{"name": {"deep": [%s]}, "lat": 1}'])
def test_a_number_json_cannot_write_is_refused_and_not_a_server_error(
    client, sent, shape
):
    """The raw body, as a robot sends it: Python's json reads these words."""
    r = client.post(
        "/auth/register/producer",
        content=shape % sent,
        headers={"Content-Type": "application/json"},
    )
    assert r.status_code == 422, r.text


def test_a_search_near_nowhere_is_not_a_server_error(client, db):
    response = client.get("/producers", params={"lat": "NaN", "lng": "NaN"})
    assert response.status_code == 200, response.text
    assert response.json() == []


def test_a_name_cannot_turn_the_text_after_it_around():
    from app.schemas.product_order_buy import _clean

    assert _clean("\u202eדנה\u202c \u2066לוי\u2069") == "דנה לוי"
    assert _clean("ד״ר O\u2019Brien 🍞") == "ד״ר O\u2019Brien 🍞"
