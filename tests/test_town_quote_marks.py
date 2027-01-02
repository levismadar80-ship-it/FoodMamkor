"""A town with a geresh or gershayim is suggested whichever form of the mark
was typed (' ׳ ’, " ״ ”), or when the word was pasted with an invisible
direction mark. The stored name stays as it is."""

import pytest

from app.data.cities import city_variants
from app.models.models import City
from app.utils.text_marks import fold_marks, mark_forms
from tests.conftest import make_producer


@pytest.mark.parametrize("typed", ["מג'דל", "מג׳דל", "מג’דל", "מג`דל", "\u200fמג'דל"])
def test_a_town_with_a_geresh_is_suggested(client, db, typed):
    db.add_all([City(name_he="מג'דל שמס"), City(name_he="חיפה")])
    db.commit()
    assert client.get("/cities", params={"q": typed}).json() == ["מג'דל שמס"]


def test_the_town_a_business_typed_with_another_geresh_is_suggested(client, db):
    db.add(City(name_he="חיפה"))
    make_producer(db, name="דבש", city="ביר הדאג׳")
    assert client.get("/cities", params={"q": "ביר הדאג'"}).json() == ["ביר הדאג׳"]


def test_a_town_filter_finds_every_stored_form():
    assert {"ג'ת", "ג׳ת", "ג’ת"} <= set(city_variants("ג׳ת"))


def test_the_fold_itself():
    assert fold_marks("\u2067מג׳דל\u2069") == "מג'דל"
    assert fold_marks("כרם מהר''ל") == 'כרם מהר"ל'
    assert mark_forms("דבש") == ["דבש"]
