"""MEH-4467: requests the fuzz run of 25/12/2026 turned into a 500.

Each is a request no screen sends and any robot can. The server refuses it
with a 422; before the fix the validator or the database driver raised.
"""

import uuid

import pytest
from pydantic import ValidationError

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
