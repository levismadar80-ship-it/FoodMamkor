"""MEH-4456 — docs/analytics-events.tsv lists every analytics event, made true by this test.

Every event goes through `trackEvent(name, props)` in frontend/lib/analytics.js
(the one door to PostHog). This test reads the frontend source for those calls
and compares the names with the ledger:
  - an event sent but not listed → red (say what it measures);
  - a listed event no code sends → red (renamed or removed: the PostHog
    insights that use the old name break silently, so fix them too);
  - a call whose name is not a string literal, or an aliased import → red,
    because then the name cannot be read here.

Source-text by nature (it documents the code, testing.md MEH-3531).
"""

from __future__ import annotations

import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LEDGER = REPO / "docs" / "analytics-events.tsv"
FRONTEND = REPO / "frontend"
DIRS = ("app", "components", "lib", "hooks")
EXT = {".js", ".jsx", ".ts", ".tsx", ".mjs"}
DEFINITION = FRONTEND / "lib" / "analytics.js"

# A literal name ends the argument (`,` or `)`); "a" + x is not a literal.
CALL = re.compile(r"\btrackEvent\(\s*(['\"`])([^'\"`$]+)\1\s*[,)]")
ANY_CALL = re.compile(r"\btrackEvent\(\s*(?=\S)")
ALIAS = re.compile(r"\btrackEvent\s+as\s+\w+")


def source_files() -> list[Path]:
    out = []
    for d in DIRS:
        for path in (FRONTEND / d).rglob("*"):
            if (
                path.suffix in EXT
                and "__tests__" not in path.parts
                and path != DEFINITION
            ):
                out.append(path)
    return sorted(out)


def scan(files: list[Path]) -> tuple[dict[str, set[str]], list[str]]:
    """event → files that send it; plus problems (non-literal call, alias)."""
    events: dict[str, set[str]] = {}
    problems: list[str] = []
    for path in files:
        text = path.read_text(encoding="utf-8")
        rel = str(path.relative_to(REPO)) if path.is_relative_to(REPO) else str(path)
        literal = list(CALL.finditer(text))
        for m in literal:
            events.setdefault(m.group(2), set()).add(rel)
        starts = {m.start() for m in literal}
        for m in ANY_CALL.finditer(text):
            if m.start() not in starts:
                line = text.count("\n", 0, m.start()) + 1
                problems.append(
                    f"{rel}:{line}: trackEvent name is not a string literal"
                )
        for m in ALIAS.finditer(text):
            line = text.count("\n", 0, m.start()) + 1
            problems.append(f"{rel}:{line}: trackEvent imported under another name")
    return events, problems


def ledger() -> dict[str, str]:
    out: dict[str, str] = {}
    for line in LEDGER.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, _, what = line.partition("\t")
        assert what.strip(), f"analytics-events.tsv: say what {name} measures"
        assert name not in out, f"analytics-events.tsv: {name} twice"
        out[name] = what
    return out


def test_every_event_is_listed_and_every_row_is_sent() -> None:
    events, problems = scan(source_files())
    assert not problems, problems
    # Control: the scan reads real calls (an empty scan would make both
    # comparisons below vacuous).
    assert "contact_clicked" in events
    # A floor the scan must reach (44 on 08/12): a scan that lost a directory
    # would still find contact_clicked.
    assert len(events) >= 40, sorted(events)
    rows = ledger()
    missing = sorted(set(events) - set(rows))
    stale = sorted(set(rows) - set(events))
    assert not missing, (
        "analytics events sent but not in docs/analytics-events.tsv — add a row "
        f"saying what each measures: { {e: sorted(events[e]) for e in missing} }"
    )
    assert not stale, (
        "docs/analytics-events.tsv lists events no code sends (renamed or "
        f"removed? fix the PostHog insights that use them): {stale}"
    )


def test_the_scan_sees_multiline_calls_and_refuses_what_it_cannot_read(
    tmp_path: Path,
) -> None:
    f = tmp_path / "x.jsx"
    f.write_text(
        'trackEvent(\n  "two_lines", { a: 1 });\n'
        "trackEvent(name);\n"
        'trackEvent("prefix_" + kind, {});\n'
        'import { trackEvent as t } from "@/lib/analytics";\n'
    )
    events, problems = scan([f])
    assert set(events) == {"two_lines"}
    assert len(problems) == 3
