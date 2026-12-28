"""Which design skills ran in the reports that docs/checks points at.

Why (Sapir 25/12/2026, MEH-4467): a card passed its check with every button
looking the same, because the skill that asks about arrangement never ran on
it, and the record said only "looked at". The skills belong to the report, not
to each of its pages, so docs/checks/skills.tsv holds one line per report and
the rows stay as they are. Used by check_tracker.py.
"""

from __future__ import annotations

import csv
from pathlib import Path

TABLE = "docs/checks/skills.tsv"
# The skills every screen needs: the five of .claude/required-skills.json for a
# page or a component, arrange among them (order, grouping, which button leads).
WANTED = [
    "arrange",
    "critique",
    "polish",
    "screenshot-review",
    "web-design-guidelines",
]


def read(base: Path) -> dict[str, set[str]]:
    """Report -> the skills that ran in it. Two lines for one report add up."""
    ran: dict[str, set[str]] = {}
    path = base / TABLE
    if path.exists():
        with path.open(encoding="utf-8", newline="") as fh:
            for row in csv.DictReader(fh, delimiter="\t", quoting=csv.QUOTE_NONE):
                names = (row["skills"] or "").split(",")
                ran.setdefault(row["evidence"], set()).update(n for n in names if n)
    return ran


def unknown(base: Path, names: set[str]) -> list[str]:
    """Names with no folder in .claude/skills: a typo would count as never ran."""
    return sorted(
        n for n in names if not (base / ".claude/skills" / n / "SKILL.md").exists()
    )


def faults(base: Path) -> list[str]:
    return [
        f"{TABLE}: {evidence}: no skill named «{n}»"
        for evidence, names in read(base).items()
        for n in unknown(base, names)
    ]


def record(base: Path, evidence: str, names: set[str]) -> None:
    if names <= read(base).get(evidence, set()):
        return
    path = base / TABLE
    if not path.exists():
        path.write_text("evidence\tskills\n", encoding="utf-8")
    with path.open("a", encoding="utf-8") as fh:
        fh.write(f"{evidence}\t{','.join(sorted(names))}\n")


def part(base: Path, rows: list[dict]) -> list[str]:
    """For the report: on how many looked-at screens each wanted skill ran."""
    ran = read(base)
    seen = [
        r for r in rows if r["check"] == "look" and r["result"] in ("passed", "found")
    ]
    out = ["## סקילי עיצוב", "", f"מתוך {len(seen)} מסכים שהסתכלו עליהם:", ""]
    for skill in WANTED:
        done = sum(skill in ran.get(r["evidence"], set()) for r in seen)
        out.append(f"- {skill}: רשום שרץ על {done}")
    return [*out, ""]
