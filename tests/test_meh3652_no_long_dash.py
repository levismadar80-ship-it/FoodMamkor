"""MEH-3652: no long dash in text a model writes for a reader, and an email
subject loses its brand prefix inside the email, whichever mark joins it."""

import json
from pathlib import Path

import pytest

from app.services import ai_text, email_layout, moderation_common, owner_assistant_tools


CASES = json.loads(
    (Path(__file__).parent / "fixtures" / "long_dash_cases.json").read_text("utf-8")
)


@pytest.mark.parametrize("case", CASES, ids=lambda case: case["text"][:30])
def test_strip_long_dash(case):
    """The site runs the same cases (DescriptionCardLongDash.test.jsx)."""
    assert ai_text.strip_long_dash(case["text"]) == case["clean"]


@pytest.mark.parametrize("mark", [": ", " — ", " - "])
def test_brand_prefix_is_dropped_from_the_heading(mark):
    assert (
        email_layout._BRAND_PREFIX.sub("", f"מהמקור{mark}הסרטון אושר") == "הסרטון אושר"
    )


def test_moderation_words_an_owner_reads_are_cleaned():
    out = moderation_common.verdict_from_text(
        '{"status": "FLAGGED", "reason": "חסר מחיר — הוסיפו", "suggestion": null}',
        "[t]",
    )
    assert out == {
        "status": "FLAGGED",
        "reason": "חסר מחיר, הוסיפו",
        "suggestion": None,
    }


def test_the_assistant_cleans_page_text_and_leaves_names_alone():
    clean = owner_assistant_tools._clean_prose
    assert clean("description", "לחם — כל בוקר") == "לחם, כל בוקר"
    for key in ("question", "answer", "text"):
        assert clean(key, "לחם — כל בוקר") == "לחם, כל בוקר"
    assert clean("name", "לחם — שיפון") == "לחם — שיפון"


def test_a_model_answer_has_plain_quotes():
    # MEH-4467: «» read as written by AI, in an answer as in the site's text.
    assert ai_text.clean_for_reader("לוחצים \u00abשמירה\u00bb.") == 'לוחצים "שמירה".'
