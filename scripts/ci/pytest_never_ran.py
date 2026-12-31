#!/usr/bin/env python3
"""MEH-4467: a server test that was skipped for a reason nobody approved turns the nightly red.

Counted on 31/12/2026: seven tests of the iPhone flash detector had skipped
themselves in every run since they were written, because numpy is not a package
of the server. pytest prints one «s» for them and ends green. The approved
reasons are the `pytest` rows of scripts/ci/e2e-may-not-run.tsv.

Usage: python scripts/ci/pytest_never_ran.py <junit.xml> [...]
Exit 1: a skip whose reason is not on the list.
"""

import sys
import xml.etree.ElementTree as ET
from pathlib import Path

LIST = Path(__file__).with_name("e2e-may-not-run.tsv")


def approved(text: str) -> list[tuple[str, str]]:
    """(file, how the reason starts) of every `pytest` row."""
    rows = [line.split("\t") for line in text.splitlines() if line.startswith("pytest\t")]
    return [(row[1].strip(), row[2].strip()) for row in rows]


def unapproved(root: ET.Element, rows: list[tuple[str, str]]) -> list[tuple[str, str]]:
    found = []
    for case in root.iter("testcase"):
        skip = case.find("skipped")
        if skip is None or skip.get("type") == "pytest.xfail":
            continue
        # A file skipped as a whole has its reason in the text, not in the message.
        reason = " ".join(f"{skip.get('message') or ''} {skip.text or ''}".split())
        # A whole file carries its name in `name`, a single test in `classname`.
        name = f"{case.get('classname') or ''}.{case.get('name') or ''}".strip(".")
        if not any(Path(file).stem in name.split(".") and start in reason for file, start in rows):
            found.append((name, reason[:200]))
    return found


def main(paths: list[str]) -> int:
    if not paths:
        print(__doc__)
        return 2
    rows = approved(LIST.read_text(encoding="utf-8"))
    total, found = 0, []
    for path in paths:
        root = ET.parse(path).getroot()  # noqa: S314 -- our own pytest wrote the file a moment ago
        total += sum(1 for _ in root.iter("testcase"))
        found += unapproved(root, rows)
    if not total:
        print("pytest_never_ran: the report holds no test")
        return 2
    print(f"{total} server tests, {len(found)} skipped for a reason that is not approved")
    for name, reason in found:
        print(f"- {name}: {reason}")
    if found:
        print("Make the test run. Only when it is right that it does not, add a `pytest` row to scripts/ci/e2e-may-not-run.tsv.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
