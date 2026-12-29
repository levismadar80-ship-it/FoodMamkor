#!/usr/bin/env python3
"""new-page.py — set up the paperwork of a new page in one command.

    python scripts/scaffold/new-page.py /producers/new-thing "What it is" \
        --section "Visitors — discovery" [--feature discovery] [--area owner] [--dry-run]

Why: a new page needs the same things every time, and each one is caught by a
different guard after the push: a row in the route inventory of
docs/FEATURES.md (features-route-guard.sh), a line in its feature doc
(feature-docs-guard.sh), and a PR body with Big sites, Announced, Real data,
Business types, Screenshots, Self-check and Reviewer lines (the body guards,
see scripts/pr/check-body.sh). Doing them by hand costs a CI round per miss.

What it does:
  1. adds `| `<route>` | <what it is> |` at the end of the inventory table
     under the given «### <section>» heading of docs/FEATURES.md;
  2. with --feature <slug>, adds `frontend/app/[locale]/<route>/` to the
     **Routes** list of docs/features/<slug>.md, once the page folder exists
     (the file must exist; a new feature gets its file by hand, as
     .claude/rules/feature-docs.md says);
  3. with --area <area>, adds the page as «not checked» to
     docs/checks/rows/<area>.tsv (checks-tracker-guard.sh);
  4. prints the PR body lines a new page needs, to paste and fill.

It does not write the page itself: a page's shape (server or client, data,
metadata) is a design choice, and the closest existing page is the template.
Safe to run twice: a route already in a file is reported «already there»
and the file is left as it is. --dry-run prints and changes nothing.
"""
from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FEATURES = ROOT / "docs" / "FEATURES.md"

BODY_LINES = """\
## Big sites
<full review for a new page, workflow rule 37b: screenshots, 2-3 sites with links, gaps, recommendation>
Announced: <where users hear of it: /join list, whats-new-pending, FAQ, footer…>
Real data: <3 real businesses or texts and what the page showed for each>
Business types: <the types this page serves, per docs/business-types.md>
Skills: critique, design-review:design-principles, polish, business-type-check
Existing solution: <what was checked first>
Screenshots: <Drive folder link: phone 375 + desktop 1440>
Self-check: <rule 38: gates, preview, comments, reviewer, copy>
Reviewer: <fresh reviewer subagent and what it found>
Privacy: <the three questions, or n/a — no personal data>
Labels: run-e2e
"""


def add_inventory_row(text: str, route: str, desc: str, section: str) -> tuple[str, str]:
    if re.search(rf"^\| `{re.escape(route)}` \|", text, re.M):
        return text, "already there"
    lines = text.split("\n")
    try:
        start = next(i for i, l in enumerate(lines) if l.strip() == f"### {section}")
    except StopIteration:
        heads = [l[4:] for l in lines if l.startswith("### ")]
        raise SystemExit(f"no «### {section}» in docs/FEATURES.md. Sections: {heads}")
    last_row = None
    for i in range(start + 1, len(lines)):
        if lines[i].startswith("#"):
            break
        if lines[i].startswith("| `/"):
            last_row = i
    if last_row is None:
        raise SystemExit(f"«### {section}» has no route table to add to")
    lines.insert(last_row + 1, f"| `{route}` | {desc} |")
    return "\n".join(lines), "added"


def add_feature_route(path: Path, route: str, desc: str) -> tuple[str, str]:
    """Add `frontend/app/[locale]/<route>/` under the doc's **Routes** list.

    feature-docs-guard.sh fails on a backticked path that does not exist, so
    the line is added only once the page folder exists."""
    rel = f"frontend/app/[locale]/{route.strip('/')}/"
    text = path.read_text(encoding="utf-8")
    if f"`{rel}`" in text:
        return "already there", text
    if not (ROOT / rel).is_dir():
        return f"skipped: {rel} does not exist yet (create the page, then run again)", text
    lines = text.split("\n")
    head = next((i for i, l in enumerate(lines) if l.strip() == "**Routes**"), None)
    if head is None:
        raise SystemExit(f"{path.relative_to(ROOT)} has no **Routes** list; add the route by hand")
    j = head + 1
    while j < len(lines) and (lines[j].startswith("* ") or lines[j].startswith("  ")):
        j += 1
    lines.insert(j, f"* `{rel}` — {desc}.")
    return "added", "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("route", help="without the [locale] prefix, e.g. /producers/new-thing")
    ap.add_argument("desc", help="what the page is, one line")
    ap.add_argument("--section", required=True, help="a «### » heading of the route inventory")
    ap.add_argument("--feature", help="slug of docs/features/<slug>.md")
    ap.add_argument("--area", help="file name in docs/checks/rows/, for the record of what was checked")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()
    if not a.route.startswith("/") or re.match(r"^/(?:he|en)(?:/|$)", a.route):
        print("route starts with / and has no locale prefix", file=sys.stderr)
        return 3

    text, state = add_inventory_row(FEATURES.read_text(encoding="utf-8"), a.route, a.desc, a.section)
    print(f"docs/FEATURES.md: {state}")
    inventory_state = state
    fp = None
    if a.feature:
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", a.feature):
            print("--feature must be a feature slug", file=sys.stderr)
            return 3
        fp = ROOT / "docs" / "features" / f"{a.feature}.md"
        if not fp.exists():
            print(f"{fp.relative_to(ROOT)} does not exist; a new feature gets its file and README row by hand",
                  file=sys.stderr)
            return 3
        state, new = add_feature_route(fp, a.route, a.desc)
        print(f"{fp.relative_to(ROOT)}: {state}")
    if not a.dry_run:
        if inventory_state == "added":
            FEATURES.write_text(text, encoding="utf-8")
        if fp is not None and state == "added":
            fp.write_text(new, encoding="utf-8")

    tracker = ["scripts/ops/check_tracker.py", "add", a.area or "<area>", "page", a.route, "look"]
    if a.area and not a.dry_run:
        added = subprocess.run([sys.executable, *tracker], cwd=ROOT, capture_output=True, text=True)
        print(f"docs/checks/rows/{a.area}.tsv: {(added.stdout or added.stderr).strip()}")
        if added.returncode:
            return added.returncode
    else:
        print(f"record of checks: python {' '.join(tracker)}")

    folder = ROOT / "frontend" / "app" / "[locale]" / a.route.strip("/")
    found = [p for ext in ("js", "jsx", "ts", "tsx") if (p := folder / f"page.{ext}").exists()]
    print(f"page file: {found[0].relative_to(ROOT) if found else 'not yet: ' + str(folder.relative_to(ROOT)) + '/page.js(x)'}")
    print(f"accessibility scan: add {a.route} to SCANNED in frontend/e2e/axe-routes.ts, to EXAMPLE_PAGES when it opens only from a personal link or a flag,"
          " to REDIRECTS when it only sends on, or to NOT_SCANNED with a reason"
          " (AxeRouteCoverage.test.js fails without it)")
    print("\nPR body lines a new page needs (check them with scripts/pr/check-body.sh):\n")
    print(BODY_LINES)
    return 0


if __name__ == "__main__":
    sys.exit(main())
