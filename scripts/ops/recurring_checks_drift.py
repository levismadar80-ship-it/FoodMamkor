#!/usr/bin/env python3
"""Every scheduled workflow has its row in docs/ops/recurring-checks.md (workflow rule 49).

Sapir, 16/12/2026: «a check that is not in the list does not exist». This
lists each .github/workflows/*.yml that has a `schedule:` trigger and is not
named, by file name, in the register. Read-only; safe to run twice.

It also names a script that two scheduled workflows run, or that two rows of
the register claim: the same check twice (Sapir 24/12/2026: «צריך להוסיף את זה
שם ולא ליצור כפילות»). Two checks that do one job with different scripts are
not seen here; the register is the place to look before adding one.

It fails a state typed by hand too (recurring_checks_status.py, MEH-4821).

Exit 0 = nothing found, 1 = a missing row, a repeat or a typed state (printed),
2 = the register or the workflows folder is missing.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from recurring_checks_status import typed_states  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


def missing(workflows_dir: Path, register: Path) -> list[str]:
    text = register.read_text(encoding="utf-8")
    out = []
    for wf in sorted(workflows_dir.glob("*.yml")):
        if re.search(r"^\s*schedule:\s*$", wf.read_text(encoding="utf-8"), re.M) and wf.name not in text:
            out.append(wf.name)
    return out


# One script, two schedules, on purpose.
TWICE_ON_PURPOSE = {
    "scripts/checks/smoke_production.py": "after a release (post-deploy-checks) and all day long (uptime)",
    "scripts/ai_golden/run.py": "right after the assistant changed (post-deploy-checks) and every Sunday, for a change in the model itself",
    "scripts/ci/flaky-to-linear.mjs": "not a check: it opens the Linear card for what two different checks found (e2e flakes; slow_tests.py)",
}
_SCRIPT = re.compile(r"(?:scripts|backend|infra)/[\w./-]+\.(?:py|sh|mjs|js|gs)\b")


def repeated(workflows_dir: Path, register: Path) -> list[str]:
    users: dict[str, list[str]] = {}
    for wf in sorted(workflows_dir.glob("*.yml")):
        text = "\n".join(line for line in wf.read_text(encoding="utf-8").splitlines() if not line.lstrip().startswith("#"))
        if re.search(r"^\s*schedule:\s*$", text, re.M):
            for script in sorted(set(_SCRIPT.findall(text))):
                users.setdefault(script, []).append(wf.name)
    rows: dict[str, list[str]] = {}
    for line in register.read_text(encoding="utf-8").splitlines():
        if line.startswith("|") and line.count("|") > 6:
            for script in sorted(set(_SCRIPT.findall(line))):
                rows.setdefault(script, []).append(line.split("|")[1].strip())
    return [
        f"{script}: {' + '.join(names)}"
        for found in (users, rows)
        for script, names in found.items()
        if len(names) > 1 and script not in TWICE_ON_PURPOSE
    ]


def main() -> int:
    wf_dir = ROOT / ".github" / "workflows"
    register = ROOT / "docs" / "ops" / "recurring-checks.md"
    if not wf_dir.is_dir() or not register.is_file():
        print("recurring-checks drift: register or workflows folder not found")
        return 2
    gone = missing(wf_dir, register)
    for name in gone:
        print(f"MISSING: .github/workflows/{name} runs on a schedule and has no row in docs/ops/recurring-checks.md")
    twice = repeated(wf_dir, register)
    for line in twice:
        # «MISSING» is the word the weekly job reads out of this output.
        print(f"MISSING: one owner. The same check is there twice: {line}. Keep one, or say why in TWICE_ON_PURPOSE")
    typed = typed_states(register.read_text(encoding="utf-8"), wf_dir)
    for line in typed:
        print(f"MISSING: the state is read, not typed (MEH-4821). docs/ops/recurring-checks.md {line}")
    if not gone and not twice and not typed:
        print("recurring-checks drift: every scheduled workflow is listed, no check runs twice, no state is typed")
    return 1 if gone or twice or typed else 0


if __name__ == "__main__":
    sys.exit(main())
