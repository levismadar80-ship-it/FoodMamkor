"""The server's text patterns keep one form (MEH-4467)."""

import ast
import re
from pathlib import Path

import pytest
from app.data.cities import city_variants
from app.schemas.schemas import _normalize_contact_email
from app.services.menu_match import _delivery_cities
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
