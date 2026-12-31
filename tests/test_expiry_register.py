"""
Module:   test_expiry_register
Purpose:  The weekly job hears about every date in docs/ACCESS.md §9, also when
          the cell says more than the date, and every AI model the site calls has
          a row there: a model is switched off on a date no package update shows.
Touches:  nothing (runs scripts/checks/expiry-register-check.sh on a temp file).
Does NOT: check that the dates in docs/ACCESS.md are right.
Related:  scripts/checks/expiry-register-check.sh; docs/ACCESS.md §9.
History:  MEH-4467 (30/12/2026: three domains read as «no date yet»).
"""

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
SCRIPT = ROOT / "scripts/checks/expiry-register-check.sh"
TODAY = "2027-03-20"


def _check(tmp_path: Path, cell: str) -> str:
    register = tmp_path / "ACCESS.md"
    register.write_text(
        "<!-- expiry-register:start -->\n"
        "| Item | Expires | Who renews | How |\n|---|---|---|---|\n"
        f"| The domain | {cell} | Claude | Renew |\n"
        "<!-- expiry-register:end -->\n",
        encoding="utf-8",
    )
    run = subprocess.run(
        ["bash", str(SCRIPT), TODAY, str(register)],
        capture_output=True,
        text=True,
        check=True,
    )
    return run.stdout


@pytest.mark.parametrize(
    ("cell", "line"),
    [
        ("2027-05-05", "EXPIRY WARN: The domain — 2027-05-05 (in 46 days)"),
        ("**2027-05-05** (panel, 20/11/2026)", "EXPIRY WARN: The domain — 2027-05-05"),
        ("2027-03-01 (vendor page)", "(EXPIRED 19 days ago)"),
        ("unknown: 2026-10-16 in some copies", "EXPIRY UNKNOWN: The domain"),
        ("2027-13-45", "malformed date"),
    ],
)
def test_a_row_is_reported(tmp_path, cell, line):
    assert line in _check(tmp_path, cell)


@pytest.mark.parametrize("cell", ["none (can be revoked, 23/12/2026)", "2028-01-01"])
def test_a_row_with_nothing_to_do_is_silent(tmp_path, cell):
    assert "EXPIRY" not in _check(tmp_path, cell)


def test_every_ai_model_in_the_code_has_a_row():
    quoted = re.compile(r"""["']((?:claude|gemini)-[a-z0-9.-]*\d[a-z0-9.-]*)["']""")
    models = {
        name
        for path in (ROOT / "backend/app").rglob("*.py")
        for name in quoted.findall(path.read_text(encoding="utf-8"))
    }
    assert len(models) > 1, "the search found no model names: it is broken"
    text = (ROOT / "docs/ACCESS.md").read_text(encoding="utf-8")
    register = text.split("<!-- expiry-register:start -->")[1].split(
        "<!-- expiry-register:end -->"
    )[0]
    missing = sorted(m for m in models if f"`{m}`" not in register)
    assert not missing, f"add a row with the end date to docs/ACCESS.md §9: {missing}"
