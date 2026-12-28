#!/usr/bin/env bash
#
# Module:   market-hardcode-guard.sh
# Purpose:  Ratchet: the count of market literals (the Israel time zone, the
#           ILS currency code, the ₪ sign, a place-search country filter, the
#           972 calling code as a string) per
#           source file may only go down. A new one reads from the market
#           settings instead.
# Touches:  nothing — reads the tree and scripts/checks/market-hardcode-baseline.txt.
# Does NOT: decide what the market is. backend/app/market.py and
#           frontend/lib/site-region.js own that (MEH-4444); both are exempt.
#           It does not look at frontend/messages/*.json (copy, not code) or
#           at tests (a test asserts the Israeli value on purpose).
# Related:  scripts/checks/israel-clock-guard.sh (a second Israel-clock
#           formatter — a different question: that one asks "is there a
#           second implementation", this one "is the market hard-coded").
# History:  MEH-4444 (creation, 08/12/2026), parent MEH-4443.
#
# WHY A RATCHET AND NOT A BAN
#   On 08/12/2026 the tree held about 400 such literals. Removing them all is
#   the work of MEH-4443's later chunks; blocking them all now would red every
#   PR. So today's counts are the ceiling, file by file, and they only fall.
#   The industry pattern this follows is the per-market settings table
#   (Shopify Markets, Airbnb's per-market payment config): a value that
#   differs by country lives in one table, never in the code that uses it.
#
# WHAT COUNTS
#   A line counts once per pattern it matches. A line carrying
#   `guard-ok: <reason>` does not count (same marker as the other guards).
#
# USAGE
#   bash scripts/checks/market-hardcode-guard.sh                 # exit 1 on growth or a stale ceiling
#   bash scripts/checks/market-hardcode-guard.sh --write-baseline  # lower the ceilings (never raises one)
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

BASELINE="scripts/checks/market-hardcode-baseline.txt"
MODE="${1:-check}"

python3 - "$BASELINE" "$MODE" <<'PY'
import os
import re
import sys

baseline_path, mode = sys.argv[1], sys.argv[2]

PATTERNS = {
    "tz": re.compile(r"Asia/Jerusalem"),
    "currency-code": re.compile(r"""["']ILS["']"""),
    "currency-sign": re.compile("₪"),
    # MEH-4449: a calling code written as a string («"972"», «"+972"»).
    "phone-code": re.compile(r"""["'`]\+?972"""),
    "geocode-country": re.compile(r"countrycodes=[a-zA-Z]|[Rr]egionCodes?[\"']?\s*:\s*\[?[\"'][a-zA-Z]{2}[\"']"),
    # MEH-4443: the production host is MARKET.siteDomain; links, emails and
    # SEO should build it from there (or SITE_URL / settings.frontend_url).
    "site-domain": re.compile(r"mehamakor\.co\.il"),
    # MEH-4443: the market's date/number locale is MARKET.locale
    # (site-region.js) / MARKET.locale (market.py), not a literal tag.
    "locale-tag": re.compile(r"""["']he-IL["']"""),
}
ROOTS = [
    "backend/app",
    "frontend/app",
    "frontend/components",
    "frontend/lib",
    "frontend/hooks",
]
EXTS = (".py", ".js", ".jsx", ".ts", ".tsx", ".mjs")
EXEMPT = {"backend/app/market.py", "frontend/lib/site-region.js"}
SKIP_DIRS = {"node_modules", ".next", "__tests__", "__pycache__", "generated"}


def is_test(path):
    base = os.path.basename(path)
    return ".test." in base or ".spec." in base or base.startswith("test_")


def scan():
    counts = {}
    for root in ROOTS:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
            for name in filenames:
                path = os.path.join(dirpath, name)
                if not name.endswith(EXTS) or path in EXEMPT or is_test(path):
                    continue
                try:
                    lines = open(path, encoding="utf-8").read().split("\n")
                except (UnicodeDecodeError, OSError):
                    continue
                for line in lines:
                    if "guard-ok:" in line:
                        continue
                    for pid, rx in PATTERNS.items():
                        if rx.search(line):
                            counts[(pid, path)] = counts.get((pid, path), 0) + 1
    return counts


def read_baseline():
    base = {}
    if not os.path.exists(baseline_path):
        return base
    for raw in open(baseline_path, encoding="utf-8"):
        raw = raw.strip()
        if not raw or raw.startswith("#"):
            continue
        n, pid, path = raw.split("\t")
        base[(pid, path)] = int(n)
    return base


HEADER = (
    "# market-hardcode-guard.sh ceilings (MEH-4444): count, pattern, file (tab-separated).\n"
    "# Only ever lowered — by --write-baseline, which refuses to raise one.\n"
)

current = scan()
base = read_baseline()

if mode == "--write-baseline":
    grown = [k for k, n in current.items() if n > base.get(k, 0)]
    if base and grown:
        for pid, path in sorted(grown):
            print(f"  REFUSED {path}: {pid} {base.get((pid, path), 0)} -> {current[(pid, path)]}")
        print("market-hardcode-guard: --write-baseline never raises a ceiling.")
        sys.exit(1)
    with open(baseline_path, "w", encoding="utf-8") as fh:
        fh.write(HEADER)
        for (pid, path), n in sorted(current.items(), key=lambda kv: (kv[0][1], kv[0][0])):
            fh.write(f"{n}\t{pid}\t{path}\n")
    print(f"market-hardcode-guard: wrote {len(current)} ceilings, {sum(current.values())} literals.")
    sys.exit(0)

print(f"market-hardcode-guard (MEH-4444) — {sum(current.values())} literals in {len({p for _, p in current})} files")
fail = 0
for key in sorted(set(current) | set(base), key=lambda k: (k[1], k[0])):
    pid, path = key
    now, ceil = current.get(key, 0), base.get(key, 0)
    if now > ceil:
        fail += 1
        print(f"  FAIL {path}: {pid} {ceil} -> {now}")
        print("      A market value written into the code. Read it from backend/app/market.py (MARKET)")
        print("      or frontend/lib/site-region.js (MARKET, MARKET_TIME_ZONE), or mark the line")
        print("      'guard-ok: <reason>' when the literal is really about Israel (a test fixture, a legal text).")
    elif now < ceil:
        fail += 1
        print(f"  STALE {path}: {pid} ceiling {ceil}, now {now} — run with --write-baseline to lower it")
if fail:
    print(f"market-hardcode-guard FAILED — {fail} finding(s).")
    sys.exit(1)
print("market-hardcode-guard OK — no new market literals.")
PY
