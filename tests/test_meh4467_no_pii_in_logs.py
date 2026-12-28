"""MEH-4467: no log line writes a person's email, phone or name.

The two «email skipped» lines and the contact form logged the full address
while the rest of the mail code masked it. This reads every logger call in
backend/app as syntax, not as text, and fails on one that passes such a value
without a masking helper around it.

Cannot see: a value under a name this list does not know, or one already built
into a string or an exception's message.
"""

import ast
import re
from pathlib import Path

import pytest

APP = Path(__file__).resolve().parents[1] / "backend" / "app"
LEVELS = {"debug", "info", "warning", "error", "exception", "critical"}
PERSONAL = re.compile(r"(^|_)(email|phone|phone_number|full_name|picture_url)$")
PERSON = re.compile(r"^(user|msg|buyer|customer|author|sender|contact)$")
SAFE_CALL = re.compile(r"mask|len|bool|type|hash", re.IGNORECASE)


def _is_logger_call(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr in LEVELS
        and isinstance(node.func.value, ast.Name)
        and "log" in node.func.value.id.lower()
    )


def _personal(expr: ast.AST) -> list[str]:
    """The personal values an argument would print."""
    if isinstance(expr, ast.Call) and SAFE_CALL.search(ast.unparse(expr.func)):
        return []
    if isinstance(expr, ast.Subscript):  # phone[-4:], the last digits only
        return [] if isinstance(expr.slice, ast.Slice) else _personal(expr.value)
    if isinstance(expr, ast.Compare):  # prints True / False
        return []
    if isinstance(expr, ast.Name):
        return [expr.id] if PERSONAL.search(expr.id) else []
    if isinstance(expr, ast.Attribute):
        of_person = expr.attr == "name" and PERSON.search(ast.unparse(expr.value))
        return [ast.unparse(expr)] if of_person or PERSONAL.search(expr.attr) else []
    return [hit for child in ast.iter_child_nodes(expr) for hit in _personal(child)]


def _leaks(source: str) -> list[tuple[int, str]]:
    return [
        (node.lineno, hit)
        for node in ast.walk(ast.parse(source))
        if _is_logger_call(node)
        for arg in [*node.args, *(k.value for k in node.keywords)]
        for hit in _personal(arg)
    ]


@pytest.mark.parametrize(
    ("line", "found"),
    [
        ('logger.info("x %s", user.email)', 1),
        ('logger.info(f"x {phone}")', 1),
        ('logger.info("x %s", msg.name)', 1),
        ('logger.info("x %s", mask_email_for_log(user.email))', 0),
        ('logger.info("x %s", phone[-4:])', 0),
        ('logger.info("x %s", template.name)', 0),
        ('logger.info("x %s", bool(user.phone))', 0),
    ],
)
def test_the_reader_tells_a_leak_from_a_masked_value(line, found):
    assert len(_leaks(line)) == found


def test_no_log_line_writes_a_persons_details():
    files = list(APP.rglob("*.py"))
    assert len(files) > 100
    leaks = [
        f"{path.relative_to(APP)}:{line} {value}"
        for path in files
        for line, value in _leaks(path.read_text(encoding="utf-8"))
    ]
    assert not leaks, "mask it with app.utils.pii: " + ", ".join(leaks)
