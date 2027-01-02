#!/usr/bin/env bash
# Module:   slo-figures-guard.sh
# Purpose:  Fail when a target or limit written in docs/SLO.md differs from the constant in scripts/release/reliability.py that decides it, so the page Sapir approved and the code that gives the verdict cannot drift apart.
# Touches:  nothing. Imports reliability.py (no network) and reads docs/SLO.md
#           up to its «History» section.
# Does NOT: check the Sentry monitor levels (100+ slow, 50+ failed: they live
#           in Sentry, not in the repo), or any figure in «History», which is
#           what was measured when the targets were set. Today's figures are
#           never typed in SLO.md: reliability.py prints them.
# Related:  scripts/release/reliability.py (the one place the numbers live),
#           docs/RELEASE_CHECKLIST.md §א׳ (where the thread runs it).
# History:  MEH-4821 (creation, 01/01/2027: «no typed figures in SLO.md»).
#
# Usage:    slo-figures-guard.sh [--self-test]
# Exit:     0 every figure matches · 1 a figure is missing or different.
set -uo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" || exit 1

python3 - "${1:-}" <<'PY'
import sys
import types

sys.path.insert(0, "scripts/release")
import reliability as r  # noqa: E402

WORDS = {2: "two", 3: "three", 4: "four", 5: "five"}


def phrases(c: types.ModuleType) -> dict[str, str]:
    """constant -> the words SLO.md must say for it."""
    pct = lambda x: f"{x * 100:g}%"  # noqa: E731
    return {
        "MAX_ERROR_RATE": f"{pct(1 - c.MAX_ERROR_RATE)} of requests | {c.MAX_ERROR_RATE * 1000:g} failures in 1,000",
        "MAX_SLOW_RATE": f"{pct(1 - c.MAX_SLOW_RATE)} of requests | {c.MAX_SLOW_RATE * 1000:g} slow answers in 1,000",
        "LOW_AT": f"| Under {pct(c.LOW_AT)} |",
        "MIN_REQUESTS": f"The baseline needs {c.MIN_REQUESTS} requests",
        "ROLLBACK_*": f"ROLL BACK means {pct(c.ROLLBACK_ERROR_RATE)} failures or {pct(c.ROLLBACK_SLOW_RATE)} slow answers, at least {c.ROLLBACK_MIN} of them",
        "TIMES_WORSE": f"least {WORDS.get(c.TIMES_WORSE, c.TIMES_WORSE)} times the release before",
        "WATCH_MIN": f"({pct(c.MAX_ERROR_RATE)} or {pct(c.MAX_SLOW_RATE)}), worse than before, and at least {c.WATCH_MIN} of them",
        "MAX_LCP_MS": f"(LCP) | {c.MAX_LCP_MS / 1000:g} s |",
        "MAX_CLS": f"(CLS) | {c.MAX_CLS:g} |",
        "MAX_INP_MS": f"(INP) | {c.MAX_INP_MS} ms |",
        "MIN_READINGS": f"at least {c.MIN_READINGS} by Sentry's estimate",
    }


def problems(doc: str, c: types.ModuleType) -> list[str]:
    body = " ".join(doc.split("\n## History")[0].split())
    return [f"docs/SLO.md: SLO FIGURE: {name} in reliability.py means «{want}», and SLO.md does not say it"
            for name, want in phrases(c).items() if " ".join(want.split()) not in body]


doc = open("docs/SLO.md", encoding="utf-8").read()
# Self-test: a page that says every figure passes, and a changed constant is
# named, and only it.
good = "\n".join(phrases(r).values())
moved = types.ModuleType("moved")
moved.__dict__.update({k: getattr(r, k) for k in dir(r) if k.isupper()})
moved.MAX_INP_MS, moved.ROLLBACK_MIN = 300, 60
got = [p.split("SLO FIGURE: ")[1].split(" ")[0] for p in problems(good, moved)]
if problems(good, r) or got != ["ROLLBACK_*", "MAX_INP_MS"]:
    sys.exit(f"self-test FAIL: clean page {problems(good, r)}, changed constants gave {got}")
print("slo-figures-guard self-test PASS")
if sys.argv[1] == "--self-test":
    sys.exit(0)
found = problems(doc, r)
print("\n".join(found + [f"slo-figures: {len(phrases(r))} figures checked against reliability.py, {len(found)} different"]))
if found:
    print("Write the number the code uses (the constant decides the verdict); a new target is Sapir's, then both change together.")
sys.exit(1 if found else 0)
PY
