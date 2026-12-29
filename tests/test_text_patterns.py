"""The server's text patterns keep one form (MEH-4467)."""

import ast
import re
from pathlib import Path

import pytest
from app.data.cities import city_variants
from app.schemas.schemas import _normalize_contact_email
from app.services import form_filler, kashrut_claim_words, owner_guides
from app.services.menu_match import _delivery_cities
from app.services.page_contradictions import _LABEL_RE
from app.services.pricing_reader import _NO_VAT
from app.services.reply_writer import _plain_marks

APP = Path(__file__).resolve().parent.parent / "backend" / "app"


def test_what_the_patterns_find():
    assert _normalize_contact_email(" a@b.co.il ") == "a@b.co.il"
    for wrong in ("a@b", "a@.b", "a@b.", "a b@c.d", "a@b@c.d"):
        with pytest.raises(ValueError, match="כתובת מייל"):
            _normalize_contact_email(wrong)
    assert "תל אביב-יפו" in city_variants("תל אביב  -  יפו")
    assert _plain_marks("טעים  —  מאוד!") == "טעים, מאוד."
    assert _delivery_cities("משלוח חיפה  /  עכו - נהריה") == ["חיפה", "עכו", "נהריה"]


@pytest.mark.parametrize(
    "label, low, rest",
    [
        ("מ-₪52", "52", ""),
        ("החל מ - 29 ₪", "29", ""),
        ("35-60", "35", ""),
        ("  1,250.5 ש״ח לק״ג", "1,250.5", " לק״ג"),
        ("מ-₪99.9 לק״ג", "99.9", "לק״ג"),
    ],
)
def test_a_price_label(label, low, rest):
    found = _LABEL_RE.match(label.strip())
    assert found and (found["low"], found["rest"].strip()) == (low, rest.strip())


def test_a_label_with_no_number_is_no_price():
    assert _LABEL_RE.match("מ- ₪ לפי משקל") is None


@pytest.mark.parametrize(
    "text, free",
    [
        ("הכניסה חינם", True),
        ("חינם לילדים, 30 - ₪ למבוגרים", False),
        ("חינם, אחר כך 05 ₪", False),
        ("חינם, אחר כך ₪ 5", False),
        ("חינם, 0 ₪", True),
    ],
)
def test_free_is_not_said_beside_a_price(text, free):
    assert form_filler._free({"zero_words": ["חינם"]}, "₪|שח", text) is free


def test_a_number_is_read_with_its_unit():
    assert form_filler._number_by(20, "₪|שח", "עולה 20 - שח לאדם")
    assert not form_filler._number_by(20, "₪|שח", "הגיעו 20 שחקנים")
    assert not form_filler._number_by(20, "₪|שח", "עולה 120 שח")


def test_sentences_and_list_marks():
    split = kashrut_claim_words._SENTENCE_SPLIT.split
    assert split("טרי... כשר") == ["טרי", "... ", "כשר"]
    assert split("הרב א. כהן") == ["הרב א. כהן"]
    assert split("הרב א.. כהן") == ["הרב א.", ". ", "כהן"]
    assert kashrut_claim_words._TRAILING_MARKS.sub("", "דבש ✓ | •") == "דבש"


def test_no_vat_and_the_card_question():
    assert _NO_VAT.search('ללא - מע"מ') and _NO_VAT.search("פטור ממעמ")
    assert not _NO_VAT.search('כולל מע"מ')
    other = owner_guides._NOT_THE_CARD.search
    assert other("איפה העסקים שלי מופיעים") and other("למוצרים בר-קוד")
    assert not other("איפה הבר-קוד של החנות")


_OPENS_WITH_A_RUN = re.compile(r"(?:\\s|\\S|\[ \\t\])[*+](?!$|[?+]?\)?$)")


def _run_openings(source: str) -> list[str]:
    """Patterns given to `re` that are not in the agreed form."""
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


def test_the_patterns_keep_one_form():
    found = {
        str(path.relative_to(APP)): hits
        for path in sorted(APP.rglob("*.py"))
        if (hits := _run_openings(path.read_text(encoding="utf-8")))
    }
    assert not found, (
        "write (?<!\\s)\\s+x for \\s+x, and (?:(?<!\\s)\\s+)?x for \\s*x: "
        f"both find the same text. {found}"
    )


def test_the_rule_sees_another_form():
    assert _run_openings(r'import re; re.sub(r"\s*-\s*", "-", x)') == [r"\s*-\s*"]
    assert _run_openings(r'import re; re.compile(r"\s+")') == []
    assert _run_openings(r'import re; re.compile(r"(?<!\s)\s+x")') == []
