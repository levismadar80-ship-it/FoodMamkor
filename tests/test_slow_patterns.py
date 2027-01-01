"""Text from outside may not hold a server worker for seconds (MEH-4467).

A pattern that opens with a run of spaces («\\s*-») is tried again from every
space of the run, so its time grows with the square of the text. The contact
email was checked before any length limit, on a request of up to 6 MB, and the
city filter of the public pages has no limit at all.

CPU time, not the clock: a busy machine must not turn this red. Every case took
more than five times the limit before the fix.
"""

import ast
import re
import time
from pathlib import Path

import pytest
from app.data.cities import city_variants
from app.schemas.schemas import _normalize_contact_email
from app.services.menu_match import _delivery_cities
from app.services.owner_assistant import answer_language
from app.services.page_contradictions import _label
from app.services.pricing_reader import _clean_answer
from app.services.producer_risk import _extract_json_object
from app.services.reply_writer import _plain_marks

APP = Path(__file__).resolve().parent.parent / "backend" / "app"
LIMIT = 1.0


def _email(text: str) -> None:
    with pytest.raises(ValueError, match="כתובת מייל"):
        _normalize_contact_email(text)


def _question(text: str) -> str:
    return answer_language(text, "he")


CASES = {
    "contact email": (_email, "a@" + "." * 40_000 + "@"),
    "city filter": (city_variants, "a" + " " * 100_000 + "b"),
    "a menu row": (_delivery_cities, "a" + " " * 30_000 + "b"),
    "a question to the assistant": (_question, "a" * 30_000),
    "a price label": (_label, "10/" + " " * 100_000 + "x"),
    "an answer about prices": (_clean_answer, "a" + " " * 50_000 + "b"),
    "a risk answer": (_extract_json_object, "```{}" + " " * 100_000 + "b"),
    "a reply to a review": (_plain_marks, "a" + " " * 50_000 + "b"),
}


@pytest.mark.parametrize("name", CASES)
def test_a_long_hostile_text_is_read_at_once(name):
    read, text = CASES[name]
    start = time.process_time()
    read(text)
    assert time.process_time() - start < LIMIT


def test_what_the_patterns_find_did_not_change():
    assert _normalize_contact_email(" a@b.co.il ") == "a@b.co.il"
    for wrong in ("a@b", "a@.b", "a@b.", "a b@c.d", "a@b@c.d"):
        _email(wrong)
    assert "תל אביב-יפו" in city_variants("תל אביב  -  יפו")
    assert _plain_marks("טעים  —  מאוד!") == "טעים, מאוד."
    assert _delivery_cities("משלוח חיפה  /  עכו - נהריה") == ["חיפה", "עכו", "נהריה"]


_OPENS_WITH_A_RUN = re.compile(r"(?:\\s|\\S|\[ \\t\])[*+](?!$|[?+]?\)?$)")


def _slow_openings(source: str) -> list[str]:
    """Patterns given to `re` that open with a run of spaces, unanchored."""
    found = []
    for node in ast.walk(ast.parse(source)):
        if (
            isinstance(node, ast.Call)
            and isinstance(node.func, ast.Attribute)
            and isinstance(node.func.value, ast.Name)
            and node.func.value.id == "re"
            and node.func.attr not in {"match", "fullmatch", "escape"}
            and node.args
            and isinstance(node.args[0], ast.Constant)
            and isinstance(node.args[0].value, str)
            and _OPENS_WITH_A_RUN.match(node.args[0].value)
        ):
            found.append(node.args[0].value)
    return found


def test_no_pattern_opens_with_a_run_of_spaces():
    slow = {
        str(path.relative_to(APP)): hits
        for path in sorted(APP.rglob("*.py"))
        if (hits := _slow_openings(path.read_text(encoding="utf-8")))
    }
    assert not slow, (
        "write (?<!\\s)\\s+x for \\s+x, and (?:(?<!\\s)\\s+)?x for \\s*x: "
        f"the same text is found, in one pass. {slow}"
    )


def test_the_rule_sees_a_slow_pattern():
    assert _slow_openings(r'import re; re.sub(r"\s*-\s*", "-", x)') == [r"\s*-\s*"]
    assert _slow_openings(r'import re; re.compile(r"\s+")') == []
    assert _slow_openings(r'import re; re.compile(r"(?<!\s)\s+x")') == []
