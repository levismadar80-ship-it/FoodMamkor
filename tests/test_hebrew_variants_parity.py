"""The browser's word forms (frontend/lib/hebrew-search.js) follow the
server's (app/utils/hebrew_search.py): both test suites read one fixture, so a
rule changed on one side only fails here or in __tests__/offer-search.test.js.
"""

import json
from pathlib import Path

import pytest

from app.services.offer_search import KIND_WORDS
from app.utils.hebrew_search import token_variants

FIXTURE = Path(__file__).parents[1] / "frontend/__tests__/fixtures/hebrew-variants.json"


@pytest.mark.parametrize(
    "word, forms", json.loads(FIXTURE.read_text("utf-8")).items(), ids=str
)
def test_the_shared_word_forms(word, forms):
    assert token_variants(word) == forms


def test_the_shared_kind_words():
    shared = json.loads(FIXTURE.with_name("offer-kind-words.json").read_text("utf-8"))
    assert {kind: set(words) for kind, words in shared.items()} == KIND_WORDS
