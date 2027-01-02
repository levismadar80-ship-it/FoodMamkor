"""Two spellings of one town are one town: the shared cases of
tests/fixtures/town_key_cases.json, also read by the browser's
frontend/__tests__/townKeyShared.test.js."""

import json
from pathlib import Path

import pytest

from app.data.cities import _TOWN_OF_PART, town_key, town_keys

CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "town_key_cases.json").read_text(
        encoding="utf-8"
    )
)


@pytest.mark.parametrize("one,other", CASES["same"] + CASES["server_only_same"])
def test_two_spellings_of_one_town(one, other):
    assert town_key(one) == town_key(other) != ""


@pytest.mark.parametrize("one,other", CASES["different"])
def test_two_towns_stay_two(one, other):
    assert town_key(one) != town_key(other)


@pytest.mark.parametrize("part,town", CASES["part_of"])
def test_a_neighbourhood_answers_to_its_town(part, town):
    assert town_key(town) in town_keys(part)


@pytest.mark.parametrize("name,other", CASES["not_part_of"])
def test_a_town_does_not_answer_to_its_neighbourhood(name, other):
    assert town_key(other) not in town_keys(name)


def test_every_neighbourhood_is_in_the_shared_cases():
    assert sorted(_TOWN_OF_PART) == sorted(part for part, _town in CASES["part_of"])
