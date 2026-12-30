"""
Module:   test_expiry_register
Purpose:  The weekly job hears about every date in docs/ACCESS.md §9, also when
          the cell says more than the date.
Touches:  nothing (runs scripts/checks/expiry-register-check.sh on a temp file).
Does NOT: check the real dates in docs/ACCESS.md.
Related:  scripts/checks/expiry-register-check.sh; docs/ACCESS.md §9.
History:  MEH-4467 (30/12/2026: three domains read as «no date yet»).
"""

import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).parents[1] / "scripts/checks/expiry-register-check.sh"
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
