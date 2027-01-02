"""
Module:   exception_debt
Purpose:  Name the exception lists that stopped shrinking. A list of old faults
          that a check lets through is meant to empty; nothing ever asked about
          one that did not, so nine phone windows stood written as exceptions
          until Sapir saw one (2/1/2027). A list with lines in it that is no
          shorter than 30 days ago is a job to do, and says so once a week.
Touches:  reads scripts/checks/exception-lists.tsv and git history. Writes to
          stdout (Markdown).
Does NOT: fail a build, or count a list that its register calls `note` (kept on
          purpose, with its reason there) or one typed inside check code.
Related:  scripts/checks/exception-lists-guard.sh (a line that went stale) ·
          .github/workflows/recurring-checks.yml, job checks_tracker (adds this
          to the issue «מה עוד לא נבדק באתר») · tests/test_exception_debt.py.
History:  MEH-4821 (creation, 02/01/2027).

Usage:    python3 scripts/ops/exception_debt.py [days]
"""

from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
REGISTER = "scripts/checks/exception-lists.tsv"
# Ratchets that hold a total for each rule: the number is the debt, not the lines.
TOTALS = {"scripts/checks/eslint-ratchet-baseline.tsv", "frontend/scripts/tsc-ratchet-baseline.tsv"}


def _git(root: Path, *args: str) -> str | None:
    """What git answers, or None when it has no such thing."""
    done = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=False)
    return done.stdout if done.returncode == 0 else None


def debt(text: str, total: bool = False) -> int:
    """How much a list still lets through: its lines, or the sum of its counts."""
    lines = [line for line in text.splitlines() if line.strip() and not line.lstrip().startswith("#")]
    if not total:
        return len(lines)
    return sum(int(found[-1]) for line in lines if (found := re.findall(r"(?<![\w.])\d+(?![\w.])", line)))


def listed(text: str) -> list[str]:
    """The files of the register that are meant to empty."""
    rows = [line.split("\t") for line in text.splitlines() if line.strip() and not line.startswith("#")]
    kept = {row[0] for row in rows if row[1] == "note"}
    return [row[0] for row in rows if "::" not in row[0] and (row[0] not in kept or row[0] in TOTALS)]


def stuck(root: Path, days: int) -> tuple[list[tuple[str, int, int]], int]:
    """(list, now, then) for each one that did not shrink, and how many were read."""
    before = (_git(root, "rev-list", "-1", f"--before={days} days ago", "HEAD") or "").strip()
    if not before:
        raise SystemExit(f"exception_debt: no commit is {days} days old in this checkout, so nothing was compared (fetch the whole history)")
    found, read = [], 0
    for name in listed((root / REGISTER).read_text(encoding="utf-8")):
        now = debt((root / name).read_text(encoding="utf-8"), name in TOTALS)
        old = _git(root, "show", f"{before}:{name}")
        read += 1
        if now and old is not None and now >= debt(old, name in TOTALS):
            found.append((name, now, debt(old, name in TOTALS)))
    return sorted(found, key=lambda row: -row[1]), read


def report(rows: list[tuple[str, int, int]], read: int, days: int) -> str:
    """The part of the weekly issue, in Hebrew."""
    title = "## רשימות חריגים שהפסיקו להתקצר"
    if not rows:
        return f"{title}\n\nנבדקו {read} רשימות. כולן ריקות, חדשות, או התקצרו ב-{days} הימים האחרונים.\n"
    lines = [f"- `{name}`: {now} היום, {then} לפני {days} יום" for name, now, then in rows]
    return "\n".join([title, "", f"{len(rows)} מתוך {read} לא התקצרו ב-{days} הימים האחרונים. כל אחת היא משימה: לתקן את השורות, או להסביר ב-`{REGISTER}` למה הן נשארות.", "", *lines, ""])


if __name__ == "__main__":
    span = int(sys.argv[1]) if len(sys.argv) > 1 else 30
    print(report(*stuck(ROOT, span), span))
