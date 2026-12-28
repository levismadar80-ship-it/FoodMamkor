"""MEH-1943: a validator's sentence never shows a person an internal value.

The weekday keys (`sunday`), the enum keys (`grass_fed`, `on_vacation`) and the
field names (`cert_url`) used to be written into the Hebrew sentence. The person
now reads a plain sentence; the allowed values go to the error's `ctx`, where
the MCP tools read them back for the assistant (`client_hint`).
"""

from __future__ import annotations

import re

import pytest
from pydantic import BaseModel, ValidationError

from app import validation_messages as vm
from app.schemas import schemas
from app.schemas.catalog import ProducerLocationUpdate, ProducerOfferCreate
from app.schemas.events import EventUpdate
from app.schemas.producer import ProducerUpdate

_LATIN = re.compile(r"[A-Za-z_]{2,}")


def _first(model: type[BaseModel], **body: object) -> dict:
    with pytest.raises(ValidationError) as caught:
        model.model_validate(body)
    return vm.in_hebrew(caught.value.errors())[0]


@pytest.mark.parametrize(
    ("ranges", "sentence"),
    [
        ([], "ביום ראשון צריך להגדיר לפחות טווח שעות אחד"),
        ([{"open": "09:00"}], "ביום ראשון חסרה שעת פתיחה או שעת סגירה"),
        (
            [{"open": "9", "close": "10:00"}],
            "ביום ראשון יש שעה לא תקינה. כותבים שעות ודקות, למשל 09:00",
        ),
        (
            [{"open": "10:00", "close": "09:00"}],
            "ביום ראשון שעת הסגירה צריכה להיות אחרי שעת הפתיחה",
        ),
        (
            [{"open": "09:00", "close": "12:00"}, {"open": "11:00", "close": "13:00"}],
            "ביום ראשון טווחי השעות צריכים להיות לפי הסדר ובלי חפיפה",
        ),
        (
            [{"open": f"0{h}:00", "close": f"0{h}:30"} for h in range(4)],
            "ביום ראשון אפשר להגדיר עד 3 טווחי שעות",
        ),
    ],
)
def test_hours_name_the_day_in_hebrew(ranges: list, sentence: str) -> None:
    with pytest.raises(ValueError) as caught:
        schemas._order_window_validator({"sunday": ranges})
    assert str(caught.value) == sentence


def test_every_weekday_key_has_a_label() -> None:
    assert set(schemas._DAY_LABELS) == set(schemas._ORDER_WINDOW_DAYS)


def test_a_special_date_is_written_as_a_person_writes_it() -> None:
    with pytest.raises(ValueError) as caught:
        schemas._special_hours_validator(
            {"2026-09-05": {"ranges": [{"open": "09:00"}]}}
        )
    assert str(caught.value) == "בתאריך 5.9.2026 חסרה שעת פתיחה או שעת סגירה"


@pytest.mark.parametrize(
    ("model", "body", "allowed"),
    [
        (ProducerUpdate, {"vegan_scope": "most"}, "some"),
        (ProducerUpdate, {"gluten_free_facility": "x"}, "dedicated"),
        (ProducerUpdate, {"availability_state": "x"}, "on_vacation"),
        (ProducerUpdate, {"primary_contact_method": "fax"}, "whatsapp"),
        (ProducerUpdate, {"payment_info": {"methods": ["gold"]}}, "bit"),
        (ProducerUpdate, {"order_window": {"someday": []}}, "sunday"),
        (
            ProducerOfferCreate,
            {"offer_type": "x", "expires_at": "2099-01-01"},
            "custom",
        ),
    ],
)
def test_an_unknown_key_reads_as_not_in_the_list(
    model: type[BaseModel], body: dict, allowed: str
) -> None:
    error = _first(model, **body)
    assert error["msg"] == vm.NOT_IN_LIST
    assert allowed in error["ctx"]["allowed"]
    assert allowed in vm.client_hint(error)


@pytest.mark.parametrize(
    ("model", "body"),
    [
        (ProducerUpdate, {"reservist_owned": None}),
        (ProducerUpdate, {"grass_fed": None}),
        (ProducerUpdate, {"sells_at_markets": None}),
        (ProducerUpdate, {"by_arrangement": None}),
        (ProducerUpdate, {"payment_info": {"iban": "1"}}),
        (ProducerUpdate, {"special_hours": {"2099-01-01": []}}),
        (ProducerLocationUpdate, {"kind": None}),
        (EventUpdate, {"is_active": None}),
    ],
)
def test_a_malformed_request_reads_as_one_plain_sentence(
    model: type[BaseModel], body: dict
) -> None:
    error = _first(model, **body)
    assert error["msg"] == vm.OTHER
    assert not _LATIN.search(error["msg"])
    assert error["ctx"]["reason"] in vm.client_hint(error)


def test_client_hint_is_empty_for_every_other_error() -> None:
    assert vm.client_hint({"type": "string_too_long", "ctx": {"max_length": 3}}) == ""
