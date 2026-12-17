#!/usr/bin/env python3
"""Every scheduled workflow has its row in docs/ops/recurring-checks.md (workflow rule 49).

Sapir, 16/12/2026: «a check that is not in the list does not exist». This
lists each .github/workflows/*.yml that has a `schedule:` trigger and is not
named, by file name, in the register. Read-only; safe to run twice.

Exit 0 = every scheduled workflow is listed, 1 = some are missing (printed),
2 = the register or the workflows folder is missing.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def missing(workflows_dir: Path, register: Path) -> list[str]:
    text = register.read_text(encoding="utf-8")
    out = []
    for wf in sorted(workflows_dir.glob("*.yml")):
        if re.search(r"^\s*schedule:\s*$", wf.read_text(encoding="utf-8"), re.M) and wf.name not in text:
            out.append(wf.name)
    return out


def main() -> int:
    wf_dir = ROOT / ".github" / "workflows"
    register = ROOT / "docs" / "ops" / "recurring-checks.md"
    if not wf_dir.is_dir() or not register.is_file():
        print("recurring-checks drift: register or workflows folder not found")
        return 2
    gone = missing(wf_dir, register)
    for name in gone:
        print(f"MISSING: .github/workflows/{name} runs on a schedule and has no row in docs/ops/recurring-checks.md")
    if not gone:
        print("recurring-checks drift: every scheduled workflow is listed")
    return 1 if gone else 0


if __name__ == "__main__":
    sys.exit(main())
