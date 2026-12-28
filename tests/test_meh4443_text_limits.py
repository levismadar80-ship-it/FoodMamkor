"""MEH-4443: a value longer than its varchar(n) column is refused as a 422,
never sent to Postgres to fail the whole save with a 500.

The 15/12/2026 audit found 312 String(n) columns and 22 inputs that reached
one with no limit (owner PUT, admin create, registration, event and
experience updates, locations, categories, outreach leads). Each is capped
here at its column's length, read from the model so the two cannot drift.
The DataError handler (app/db_errors.py) is the net under the next one.
"""

import pytest
from pydantic import ValidationError

from app.models import Category, Event, Experience, OutreachLead, Producer, Product
from app.models import DeliveryArea, ProducerLocation


def _n(model, column):
    return model.__table__.c[column].type.length


def _schemas():
    from app.schemas.catalog import (
        DeliveryAreaCreate,
        ProducerLocationCreate,
        ProducerLocationUpdate,
        ProductCreate,
        ProductUpdate,
    )
    from app.schemas.events import EventCreate, EventUpdate
    from app.schemas.experiences import ExperienceUpdate
    from app.schemas.producer import ProducerAdminCreate, ProducerUpdate
    from app.schemas.recipes_outreach import OutreachLeadUpdate
    from app.schemas.registration import ProducerRegister
    from app.schemas.site import CategoryIn

    producer_fields = [
        "city",
        "website",
        "whatsapp_group",
        "facebook",
        "external_order_form",
        "price_range",
        "kosher",
    ]
    cases = [(ProducerUpdate, f, Producer, f) for f in producer_fields]
    cases += [(ProducerAdminCreate, f, Producer, f) for f in producer_fields]
    cases += [
        (ProducerRegister, "website", Producer, "website"),
        (DeliveryAreaCreate, "city", DeliveryArea, "city"),
        (ProducerLocationCreate, "label", ProducerLocation, "label"),
        (ProducerLocationUpdate, "label", ProducerLocation, "label"),
        (ProductCreate, "price_range", Product, "price_range"),
        (ProductUpdate, "price_range", Product, "price_range"),
        (EventCreate, "registration_url", Event, "registration_url"),
        (EventUpdate, "registration_url", Event, "registration_url"),
        (EventUpdate, "city", Event, "city"),
        (ExperienceUpdate, "city", Experience, "city"),
        (CategoryIn, "name", Category, "name"),
        (CategoryIn, "emoji", Category, "emoji"),
        (OutreachLeadUpdate, "city", OutreachLead, "city"),
        (OutreachLeadUpdate, "category", OutreachLead, "category"),
    ]
    return cases


def _value(field, length):
    # URL fields are checked for a scheme; keep the value a valid URL.
    if field in {"website", "facebook", "external_order_form", "registration_url"}:
        return "https://example.com/" + "a" * (length - len("https://example.com/"))
    if field == "whatsapp_group":
        prefix = "https://chat.whatsapp.com/"
        return prefix + "a" * (length - len(prefix))
    return "א" * length


@pytest.mark.parametrize(
    "schema,field,model,column",
    _schemas(),
    ids=lambda v: getattr(v, "__name__", str(v)),
)
def test_an_input_longer_than_its_column_is_refused(schema, field, model, column):
    n = _n(model, column)
    too_long = _value(field, n + 1)
    with pytest.raises(ValidationError) as err:
        schema.model_validate({field: too_long}, strict=False)
    assert any(e["loc"][:1] == (field,) for e in err.value.errors())


@pytest.mark.parametrize(
    "schema_path", ["producer.ProducerUpdate", "recipes_outreach.OutreachLeadUpdate"]
)
def test_instagram_is_capped_after_normalising(schema_path):
    import importlib

    mod, cls = schema_path.split(".")
    schema = getattr(importlib.import_module(f"app.schemas.{mod}"), cls)
    n = _n(Producer, "instagram")
    long_url = "https://www.instagram.com/meha_makor/?igsh=" + "x" * 200
    assert schema.model_validate({"instagram": long_url}, strict=False).instagram == (
        "meha_makor"
    )
    with pytest.raises(ValidationError):
        schema.model_validate({"instagram": "a" * (n + 1)}, strict=False)


def test_the_too_long_net_is_registered_on_the_app():
    from sqlalchemy.exc import DataError

    from app.db_errors import data_error
    from app.main import app

    assert app.exception_handlers[DataError] is data_error


@pytest.mark.parametrize("unit", ["א", "🍎", "שׁ", "👩‍🌾"])
def test_city_limit_matches_postgres_code_points(unit):
    import os

    from sqlalchemy import create_engine, text
    from sqlalchemy.exc import DataError

    from app.schemas.producer import ProducerUpdate

    limit = _n(Producer, "city")
    value = unit * (limit // len(unit)) + "א" * (limit % len(unit))
    assert ProducerUpdate(city=value).city == value
    with pytest.raises(ValidationError):
        ProducerUpdate(city=value + "א")

    engine = create_engine(os.environ["DATABASE_URL"])
    try:
        with engine.connect() as conn:
            conn.exec_driver_sql(f"CREATE TEMP TABLE city_boundary (city varchar({limit}))")
            insert = text("INSERT INTO city_boundary VALUES (:city) RETURNING char_length(city)")
            assert conn.scalar(insert, {"city": value}) == limit
            with pytest.raises(DataError) as err:
                conn.execute(insert, {"city": value + "א"})
            assert err.value.orig.pgcode == "22001"
    finally:
        engine.dispose()


def _real_data_error(sqlstate_value):
    import os

    from sqlalchemy import create_engine, text
    from sqlalchemy.exc import DataError

    url = os.environ.get(
        "TEST_DATABASE_URL",
        "postgresql://postgres:postgres@localhost:5432/mehamakor_test",
    )
    eng = create_engine(url)
    try:
        with eng.connect() as conn:
            sql = (
                "CREATE TEMP TABLE t (v varchar(3)); INSERT INTO t VALUES ('abcd')"
                if sqlstate_value == "22001"
                else "SELECT 1 / 0"
            )
            try:
                conn.exec_driver_sql(sql)
            except DataError as exc:
                return exc
    finally:
        eng.dispose()
    raise AssertionError("no DataError raised")


def test_a_too_long_value_answers_422_with_the_code():
    import asyncio

    import json

    from starlette.requests import Request

    from app.db_errors import data_error

    exc = _real_data_error("22001")
    request = Request({"type": "http", "method": "PUT", "path": "/x", "headers": []})
    response = asyncio.run(data_error(request, exc))
    assert response.status_code == 422
    body = json.loads(response.body)
    assert body["detail"]["code"] == "text_too_long"
    assert body["detail"]["params"] == {"max": 3}
    assert "3 תווים" in body["detail"]["message"]


def test_a_client_asking_for_problem_json_gets_a_problem_document():
    # MEH-2109: every 4xx comes as a problem document when the client asks.
    import asyncio
    import json

    from starlette.requests import Request

    from app.db_errors import data_error

    exc = _real_data_error("22001")
    request = Request(
        {
            "type": "http",
            "method": "PUT",
            "path": "/x",
            "headers": [(b"accept", b"application/problem+json")],
        }
    )
    response = asyncio.run(data_error(request, exc))
    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/problem+json")
    body = json.loads(response.body)
    assert body["status"] == 422
    assert body["code"] == "text_too_long"
    assert body["params"] == {"max": 3}


def test_any_other_data_error_still_goes_to_the_500_path():
    import asyncio

    from starlette.requests import Request

    from app.db_errors import data_error

    exc = _real_data_error("22012")  # division_by_zero
    request = Request({"type": "http", "method": "PUT", "path": "/x", "headers": []})
    with pytest.raises(type(exc)):
        asyncio.run(data_error(request, exc))
