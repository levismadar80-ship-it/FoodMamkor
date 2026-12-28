"""MEH-4459 — the launch promise in the copy holds the billing switch.

Sapir 08/12/2026: text that turns false on its own when something changes must
be tied to the thing that changes it. «בתקופת ההשקה» sentences (free tools
during the launch) sit in messages and in the chat prompt, and none of them is
rendered by pricing.BILLING_PHASE. So the phase may not move while any of them
remains: SWITCH_ON_BLOCKERS carries a line for it, and this test fails if the
line is removed while the copy is still there.
"""

from __future__ import annotations

import re
from pathlib import Path

from app import pricing

ROOT = Path(__file__).resolve().parents[1]
BLOCKER = "launch-copy-still-promises-launch"
# 24/12: «for now it is all free» and «we make no money yet» are the same promise
# without the word «launch», and they turn false on the same day (MEH-4407).
LAUNCH_RE = re.compile(
    r"תקופת ההשקה|בהשקה|(?i:during (the )?launch|launch period)"
    r"|כרגע (גם )?(כל הכלים|הכול בחינם|הכל בחינם|לא מרוויחה)"
    r"|\{nowFee\}"  # the price page's «עכשיו: 0 ₪» (MEH-3180), true only during the launch
    r"|(?i:for now so is every tool|right now it doesn't\. mehamakor|everything is free right now)"
)
# Product copy only: messages, backend code, frontend code. Comments in code
# can match too; a match there still holds the switch, which errs safe.
SCAN_DIRS = ("frontend/messages", "frontend/app", "frontend/components", "frontend/lib", "backend/app")
SUFFIXES = {".json", ".js", ".jsx", ".py", ".html"}


def _scanned(root=ROOT) -> list[str]:
    return sorted(
        str(f.relative_to(root))
        for d in SCAN_DIRS
        if (root / d).is_dir()
        for f in (root / d).rglob("*")
        if f.suffix in SUFFIXES and "node_modules" not in f.parts and f.is_file()
    )


# Reads source text on purpose (testing.md MEH-3531): nothing runs this copy.
def _files_with_launch_copy(paths=None, root=ROOT) -> list[str]:
    paths = _scanned(root) if paths is None else paths
    return [p for p in paths if LAUNCH_RE.search((root / p).read_text(encoding="utf-8"))]


def test_the_scan_sees_a_known_launch_sentence():
    """Control: the scan finds the phrase in a file that is known to hold it,
    so an empty result below means "none left", not "the scan never ran"."""
    assert "frontend/messages/he.json" in _files_with_launch_copy()


def test_the_pattern_covers_each_phrasing_and_skips_plain_text(tmp_path):
    cases = {
        "a.json": "בתקופת ההשקה הכלים חינם",
        "b.json": "לאחר תום תקופת ההשקה",
        "c.json": "כרגע, בהשקה, הכול בחינם",
        "d.json": "For now, during launch, businesses are not charged",
        "e.json": "after the launch period ends",
        "f.json": "ההצטרפות והחנות חינם, וכרגע גם כל הכלים.",
        "g.json": "כרגע לא מרוויחה. מהמקור הוא פרויקט צעיר",
        "h.json": "כרגע הכול בחינם, בלי עמלה",
        "i.json": "Joining and your shop are free, and for now so is every tool.",
        "j.json": "Right now it doesn't. Mehamakor is a young project",
        "k.json": "עכשיו: {nowFee} ₪",
    }
    for name, text in cases.items():
        (tmp_path / name).write_text(text, encoding="utf-8")
    (tmp_path / "plain.json").write_text('{"a": "בלי הבטחה", "b": "כרגע אין קידום בתשלום"}', encoding="utf-8")
    assert _files_with_launch_copy([*cases, "plain.json"], tmp_path) == sorted(cases)


def test_launch_copy_holds_the_billing_switch():
    """The id must be listed; the phase gate itself is
    test_meh3180_billing_state.py::test_the_switch_stays_off_while_a_known_hole_is_open."""
    found = _files_with_launch_copy()
    if found:
        assert BLOCKER in pricing.SWITCH_ON_BLOCKERS, (
            f"{found} still promise the launch period; keep {BLOCKER!r} in "
            "SWITCH_ON_BLOCKERS until that copy is rewritten or gated by phase"
        )
