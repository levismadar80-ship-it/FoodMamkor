"""MEH-4467 — a phone or an email is proved once.

Sapir, 29/12/2026: the dashboard's WhatsApp code marked the business verified
and not the account, so the order form asked the same person for a code to the
same number. Each flow was right by its own tests, and the duplicate-code scan
saw two different screens. Nobody had to say, when a proof was added, what
becomes of it for the person who gave it.

So every function that checks a code, or marks a phone or an email proved, has
a row in docs/proofs-kept.tsv: what is proved, what the person's account keeps
of it, and the test that walks it, or why nothing is kept. A new one without a
row goes red, and so does a row whose function or test is gone.

Closest existing checks, and why they do not see this: test_data_ownership.py
(which module writes a column, not who should also hear of it) and
test_meh4454_route_access_map.py (who may call a route).

Not checked here: that the words in the row are true (the rule-5a reviewer
reads them), a proof written through setattr() or raw SQL, and a flow that asks
for a code without looking at the account first.

It reads source, by syntax tree: the subject is a list of places, and nothing
runs that would name them.
"""

from __future__ import annotations

import ast
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
APP = REPO / "backend" / "app"
REGISTRY = REPO / "docs" / "proofs-kept.tsv"

PROOF_FIELDS = {"phone_verified", "phone_verified_at", "email_verified"}
CODE_CHECKS = {"code_matches"}
COLUMNS = 4


def _is_proof(value: ast.expr) -> bool:
    """`= True` and `= <a time>` prove; `= False` and `= None` take back."""
    return not (isinstance(value, ast.Constant) and not value.value)


def _field(node: ast.expr | None) -> str | None:
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return None


def _proves(node: ast.AST) -> bool:
    if isinstance(node, ast.Assign):
        return _is_proof(node.value) and any(
            isinstance(t, ast.Attribute) and t.attr in PROOF_FIELDS
            for t in node.targets
        )
    if isinstance(node, ast.Dict):
        return any(
            _field(k) in PROOF_FIELDS
            # A column key (`User.phone_verified_at: stamp`) is a write; a text
            # key with a computed value is an answer that only repeats the mark.
            and (
                _is_proof(v)
                if isinstance(k, ast.Attribute)
                else isinstance(v, ast.Constant) and v.value is True
            )
            for k, v in zip(node.keys, node.values)
        )
    if isinstance(node, ast.Call):
        name = getattr(node.func, "attr", None) or getattr(node.func, "id", None)
        if name in CODE_CHECKS:
            return True
        return name == "User" and any(
            k.arg in PROOF_FIELDS and _is_proof(k.value) for k in node.keywords
        )
    return False


def _sites_in(source: str, where: str) -> set[str]:
    return {
        f"{where}::{fn.name}"
        for fn in ast.walk(ast.parse(source))
        if isinstance(fn, ast.FunctionDef | ast.AsyncFunctionDef)
        and any(_proves(node) for node in ast.walk(fn))
    }


def _sites() -> set[str]:
    found: set[str] = set()
    for path in sorted(APP.rglob("*.py")):
        found |= _sites_in(
            path.read_text(encoding="utf-8"), path.relative_to(APP).as_posix()
        )
    return found


def _rows() -> dict[str, list[str]]:
    rows = [
        line.split("\t")
        for line in REGISTRY.read_text(encoding="utf-8").splitlines()
        if line and not line.startswith("#")
    ]
    assert all(len(r) == COLUMNS and all(c.strip() for c in r) for r in rows), rows
    assert len({r[0] for r in rows}) == len(rows), "a place is listed twice"
    return {r[0]: r[1:] for r in rows}


def test_the_scan_sees_each_shape_of_a_proof():
    code = """
def a(u): u.phone_verified = True
def b(u): u.phone_verified_at = now()
def c(): return User(email_verified=True)
def d(): return {"email_verified": True}
def e(q): q.update({User.email_verified: True})
def f(): return one_time_secret.code_matches(x, y, z)
def no1(u): u.phone_verified = False
def no2(u): u.phone_verified_at = None
def no3(): return User(email_verified=False)
def no4(u): return u.phone_verified
"""
    assert _sites_in(code, "x") == {f"x::{n}" for n in "abcdef"}
    # The bug this file is for: the dashboard's code is one of the places.
    assert "routers/producer_me_review.py::confirm_phone_otp" in _sites()


def test_every_proof_says_what_the_account_keeps():
    found, listed = _sites(), set(_rows())
    assert not found - listed, (
        "A code is checked, or a phone or an email is marked proved, with no row in "
        "docs/proofs-kept.tsv. Say what the person's account keeps, so nobody asks "
        f"her for the same proof again: {sorted(found - listed)}"
    )
    assert not listed - found, (
        f"rows for places that are gone: {sorted(listed - found)}"
    )


def test_every_named_test_exists():
    for site, (_, _, held) in _rows().items():
        if not held.startswith("tests/"):
            assert held.startswith("none: "), f"{site}: a test, or \"none: <why>\""
            continue
        path, name = held.split("::")
        assert f"def {name}(" in (REPO / path).read_text(encoding="utf-8"), held
