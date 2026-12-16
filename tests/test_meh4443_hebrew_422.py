"""MEH-4443 item 7: a 422 from Pydantic's own checks reads in Hebrew.

Before: a field one character too long answered `String should have at most
1000 characters`, and the site (frontend lib/errors.js `detailToMessage`)
printed that English to the person. Now each error's `msg` is the Hebrew
sentence Sapir approved on 16/12/2026; `type`, `loc` and `ctx` are unchanged.
The errors below are made by Pydantic itself, not written by hand, so a
Pydantic upgrade that renames a type goes red here.
"""

from __future__ import annotations

from datetime import date
from typing import Annotated, Literal

import pytest
from pydantic import (
    AnyHttpUrl,
    BaseModel,
    EmailStr,
    Field,
    TypeAdapter,
    ValidationError,
)

from app import validation_messages as vm


def _error(annotation: object, value: object) -> dict:
    with pytest.raises(ValidationError) as caught:
        TypeAdapter(annotation).validate_python(value)
    return caught.value.errors()[0]


@pytest.mark.parametrize(
    ("annotation", "value", "expected"),
    [
        (Annotated[str, Field(max_length=3)], "abcd", "אפשר עד 3 תווים"),
        (Annotated[str, Field(min_length=2)], "a", "צריך לפחות 2 תווים"),
        (int, "שלוש", vm.NOT_A_NUMBER),
        (float, "x", vm.NOT_A_NUMBER),
        (Annotated[int, Field(ge=1)], 0, "המספר צריך להיות 1 או יותר"),
        (Annotated[int, Field(gt=0)], 0, "המספר צריך להיות 1 או יותר"),
        (Annotated[int, Field(le=10)], 11, "המספר צריך להיות עד 10"),
        (Annotated[int, Field(lt=10)], 10, "המספר צריך להיות עד 9"),
        (Annotated[float, Field(gt=0.5)], 0.1, vm.OTHER),
        (Annotated[list[int], Field(max_length=2)], [1, 2, 3], "אפשר עד 2 פריטים"),
        (Literal["a", "b"], "c", vm.NOT_IN_LIST),
        (EmailStr, "not-an-email", vm.BAD_EMAIL),
        (AnyHttpUrl, "not a link", vm.BAD_LINK),
        (date, "31/02", vm.BAD_DATE),
        (Annotated[str, Field(pattern=r"^\d+$")], "abc", vm.OTHER),
    ],
)
def test_pydantic_error_gets_its_hebrew_sentence(
    annotation: object, value: object, expected: str
) -> None:
    error = _error(annotation, value)
    assert not vm._HEBREW.search(error["msg"]), "control: Pydantic answered in English"
    assert vm.hebrew_message(error) == expected


def test_missing_field() -> None:
    class M(BaseModel):
        name: str

    with pytest.raises(ValidationError) as caught:
        M.model_validate({})
    assert vm.hebrew_message(caught.value.errors()[0]) == vm.MISSING


def test_a_validator_that_wrote_hebrew_is_kept() -> None:
    error = {"type": "value_error", "msg": "Value error, שאלה יכולה להכיל עד 80 תווים"}
    assert vm.hebrew_message(error) == error["msg"]


def test_the_site_gets_hebrew_and_keeps_type_loc_ctx(client) -> None:
    r = client.post(
        "/reports/producer-info",
        json={"producer_slug": "x", "message": "א" * 1001},
    )
    assert r.status_code == 422
    (error,) = r.json()["detail"]
    assert error["msg"] == "אפשר עד 1000 תווים"
    assert error["type"] == "string_too_long"
    assert error["loc"] == ["body", "message"]
    assert error["ctx"] == {"max_length": 1000}


def test_an_agent_asking_for_problem_json_gets_hebrew_too(client) -> None:
    r = client.post(
        "/reports/producer-info",
        json={"message": "שעות לא נכונות"},
        headers={"Accept": "application/problem+json"},
    )
    assert r.status_code == 422
    assert r.headers["content-type"].startswith("application/problem+json")
    assert vm.MISSING in r.text
