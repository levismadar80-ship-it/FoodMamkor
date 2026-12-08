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
LAUNCH_RE = re.compile(r"בתקופת ההשקה|(?i:during the launch)")
SCANNED = (
    "frontend/messages/he.json",
    "frontend/messages/en.json",
    "backend/app/routers/chat.py",
    "backend/app/services/chat_site_knowledge.py",
)


def _files_with_launch_copy(paths=SCANNED, root=ROOT) -> list[str]:
    return [p for p in paths if LAUNCH_RE.search((root / p).read_text(encoding="utf-8"))]


def test_the_scan_sees_a_known_launch_sentence():
    """Control: the scan finds the phrase in a file that is known to hold it,
    so an empty result below means "none left", not "the scan never ran"."""
    assert "backend/app/routers/chat.py" in _files_with_launch_copy()


def test_the_scan_finds_nothing_in_a_file_without_it(tmp_path):
    (tmp_path / "x.json").write_text('{"a": "בלי הבטחה"}', encoding="utf-8")
    assert _files_with_launch_copy(("x.json",), tmp_path) == []


def test_launch_copy_holds_the_billing_switch():
    found = _files_with_launch_copy()
    if found:
        assert BLOCKER in pricing.SWITCH_ON_BLOCKERS, (
            f"{found} still promise the launch period; keep {BLOCKER!r} in "
            "SWITCH_ON_BLOCKERS until that copy is rewritten or gated by phase"
        )
