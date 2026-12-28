"""MEH-3604 / MEH-4440 — the code index: one line per code module, made from the code.

Every module under backend/app, frontend/lib, frontend/hooks,
frontend/components and the non-route files under frontend/app has one row:
its path and the first line of its header comment. Since MEH-4440 the rows are
computed on demand by scripts/code_index.py and are not kept in git, so they
can never be stale and two PRs can never conflict on them.

Checks:
  1. a module with no header comment fails unless it is in
     scripts/checks/code-index-no-header-baseline.txt, which only shrinks;
  2. the baseline names no file that is gone or that now has a header;
  3. the summary extraction, anchored to real files;
  4. a search finds a real module by a word from its header;
  5. a search finds the browser check that already does a job (MEH-4467);
  6. every folder of code is in the index or exempt with a reason, and
     docs/CODE_INDEX.md keeps no copy of the rows.
Source-text by nature (it documents the code, testing.md MEH-3531).
"""

from __future__ import annotations

import importlib.util
import subprocess
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
BASELINE = REPO / "scripts" / "checks" / "code-index-no-header-baseline.txt"
_spec = importlib.util.spec_from_file_location("code_index", REPO / "scripts" / "code_index.py")
code_index = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(code_index)
collect, _py_header, _js_header, _summary = (
    code_index.collect, code_index._py_header, code_index._js_header, code_index._summary
)


def _baseline() -> set[str]:
    return {
        l.strip()
        for l in BASELINE.read_text(encoding="utf-8").splitlines()
        if l.strip() and not l.startswith("#")
    }


def test_a_new_module_has_a_header_comment():
    headerless = {rel for rows in collect().values() for rel, s in rows if not s}
    new = sorted(headerless - _baseline())
    assert not new, (
        "These modules have no header comment, so the code index cannot say what "
        "they do. Add a header (code-execution.md §14 — at least a Purpose line):\n  "
        + "\n  ".join(new)
    )


def test_the_no_header_baseline_only_shrinks():
    headerless = {rel for rows in collect().values() for rel, s in rows if not s}
    stale = sorted(_baseline() - headerless)
    assert not stale, (
        "Remove these lines from scripts/checks/code-index-no-header-baseline.txt "
        "— the file is gone or now has a header:\n  " + "\n  ".join(stale)
    )


def test_summary_extraction_self_check():
    """Anchored to real files (MEH-1909): a §14 header, a JSDoc header, a bare one."""
    assert _py_header(REPO / "backend/app/services/rescue_digest.py").startswith(
        "At pickup_start, send one WhatsApp message"
    )
    assert _js_header(REPO / "frontend/lib/highlight-match.js").startswith("highlightMatch(text, query)")
    assert _summary(["Module: x", "Purpose:  does A", "  and B.", "Touches: db"]) == "does A and B."
    assert _summary([]) == ""


def test_search_finds_a_module_by_a_word_in_its_header():
    rows = code_index.search(["highlightMatch"])
    assert any(r.startswith("frontend/lib/highlight-match.js — ") for r in rows), rows
    assert code_index.search(["no-such-word-anywhere-xyz"]) == []


def test_search_finds_the_browser_check_that_already_does_the_job():
    """25/12/2026: a nightly keyboard walk was planned as new while spec 88 did
    it, because no browser check was in the index."""
    tools, _tests = code_index.search_checks(["Shift+Tab", "focused"])
    assert tools[0].startswith("frontend/e2e/flows/88-focus-not-covered.spec.ts — Walking a page"), tools
    _tools, tests = code_index.search_checks(["highlightMatch"])
    assert any("highlight" in t.lower() for t in tests), tests


def test_a_check_without_a_header_is_described_by_its_titles():
    assert code_index._titles('test("saves the form", async () => {})') == "saves the form"
    assert code_index._titles("def test_the_cart_total():\n    pass") == "the cart total"


def test_every_browser_check_says_what_it_checks():
    rows = code_index.collect_checks()["frontend/e2e"]
    specs = [(rel, s) for rel, s in rows if rel.endswith(".spec.ts")]
    assert len(specs) > 100, "the walk found almost no specs"
    assert not [rel for rel, s in specs if not s]


def test_every_code_folder_is_in_the_index():
    out = subprocess.run(
        ["git", "ls-files"], cwd=REPO, capture_output=True, text=True, check=True
    ).stdout.splitlines()
    exts = code_index.JS_EXT | {".cjs", ".py", ".sh"}
    folders = {Path(f).parent.as_posix() for f in out if Path(f).suffix in exts}
    listed = [r for r, _ in code_index.ROOTS + code_index.CHECK_ROOTS]
    # A parent that is exempt covers its own files and the folders under it that
    # are not code homes; `backend` and `frontend` cover only their own files.
    own_files_only = {".claude", "backend", "frontend"}

    def covered(folder: str) -> bool:
        if any(folder == r or folder.startswith(r + "/") for r in listed):
            return True
        return any(
            folder == r or (r not in own_files_only and folder.startswith(r + "/"))
            for r in code_index.NOT_INDEXED
        )

    missing = sorted(f for f in folders if not covered(f))
    assert not missing, (
        "These folders hold code nobody can find in the index. Add them to "
        "CHECK_ROOTS in scripts/code_index.py, or to NOT_INDEXED with a reason:\n  "
        + "\n  ".join(missing)
    )


def test_the_doc_keeps_no_copy_of_the_rows():
    """The copy went stale: on 25/12/2026 it lacked 678 of 2,072 modules."""
    doc = (REPO / "docs/CODE_INDEX.md").read_text(encoding="utf-8")
    assert "BEGIN GENERATED" not in doc
    assert not [line for line in doc.splitlines() if line.startswith("| `")]
