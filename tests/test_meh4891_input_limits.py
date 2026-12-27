"""MEH-4891: a value that cannot be stored or used is refused at the door.

The sizes of every request field are held by guard 4 of
tests/test_meh3022_resource_caps.py; here is what each value does after it.
"""

import csv

import pytest
from pydantic import ValidationError

from app.schemas.registration import ProducerRegister, UserRegister
from app.schemas.rescue import RescueTypicalItemsIn
from app.schemas.site import AlertPrefsIn
from app.services import approved_edit_moderation, catalog_sources, submission_gate

SUBSCRIPTION = {
    "endpoint": "https://fcm.googleapis.com/fcm/send/abc",
    "keys": {"p256dh": "B" * 87, "auth": "A" * 22},
}


@pytest.mark.parametrize("value", [float("inf"), float("-inf"), float("nan")])
def test_a_point_that_is_not_a_place_does_not_count(value):
    assert submission_gate._is_usable_coord(value) is False
    assert submission_gate._is_usable_coord(32.1) is True


@pytest.mark.parametrize("model", [UserRegister, ProducerRegister])
def test_a_nul_character_is_refused_before_the_handler(model):
    for body in ({"city": "חיפה\x00"}, {"delivery_areas": [{"city": "\x00"}]}):
        with pytest.raises(ValidationError) as err:
            model.model_validate(body)
        assert "תו שאי אפשר לשמור" in str(err.value)
    deep: list = []
    for _ in range(5000):
        deep = [deep]
    with pytest.raises(ValidationError):  # missing fields, not a crash
        model.model_validate({"extra": deep})


def test_only_what_a_push_needs_is_kept():
    extra = {**SUBSCRIPTION, "expirationTime": None, "note": "x" * 5000}
    assert AlertPrefsIn(push_subscription=extra).push_subscription == SUBSCRIPTION
    with pytest.raises(ValidationError):
        AlertPrefsIn(push_subscription={"endpoint": SUBSCRIPTION["endpoint"]})


def test_the_usual_items_of_a_bag_are_plain_short_lines():
    assert RescueTypicalItemsIn(items=["<b>לחם</b>", "  ", "תה"]).items == ["לחם", "תה"]
    with pytest.raises(ValidationError):
        RescueTypicalItemsIn(items=["א" * 301])


def test_text_too_long_to_check_goes_to_a_person(monkeypatch):
    monkeypatch.setattr(
        approved_edit_moderation, "get_async_client", None, raising=False
    )
    texts = {"description": "א" * 60_001}
    assert approved_edit_moderation.check_or_reject(texts, "x") == "FLAGGED"


@pytest.mark.parametrize("delimiter", [",", ";", "\t"])
def test_a_product_file_is_read_with_its_own_delimiter(delimiter, monkeypatch):
    def guess(*a, **k):
        raise AssertionError("no guessing")

    monkeypatch.setattr(csv.Sniffer, "sniff", guess)
    rows = [["שם, מוצר", "מחיר"], ["לחם; כוסמין", "30"]]
    text = "\n".join(delimiter.join(f'"{c}"' for c in row) for row in rows)
    assert list(catalog_sources._reader(text.encode())) == rows


def test_a_comma_inside_a_title_is_not_the_delimiter():
    text = "שם;מחיר, בשקלים\nלחם;30"
    assert next(iter(catalog_sources._reader(text.encode()))) == ["שם", "מחיר, בשקלים"]


@pytest.mark.parametrize(
    "title", ['מק"ט;שם;מחיר', '"שם\nמוצר";"מחיר";יחידה', "\ufeffשם;מוצר;מחיר"]
)
def test_a_title_row_with_quotes_or_a_line_break_keeps_its_columns(title):
    first = next(iter(catalog_sources._reader((title + "\n1;לחם;30").encode())))
    assert len(first) == 3


def test_a_number_that_is_not_one_is_refused_in_hebrew(client):
    body = '{"email": "a@example.com", "password": "sod-gadol-12", "x": 1e999, "phone": 1e999}'
    res = client.post(
        "/auth/register", content=body, headers={"Content-Type": "application/json"}
    )
    assert res.status_code == 422
    assert "sod-gadol-12" not in res.text
