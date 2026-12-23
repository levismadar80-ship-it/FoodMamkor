#!/usr/bin/env bash
#
# Module:   ltr-placement-guard.sh
# Purpose:  FAIL when one JSX element carries both dir="ltr" and a class that
#           places it among its RTL neighbours by inline start/end: an offset
#           (start-*, end-*, -start-*, -end-*) or a margin (ms-*, me-*).
#           CSS resolves start/end on an element by that element's OWN
#           direction, so dir="ltr" turns `start-3` into `left` and `ms-2` into
#           `margin-left`. On a Hebrew page that is the wrong side.
# Touches:  nothing: reads frontend/{app,components} *.js/*.jsx/*.tsx, writes stdout.
# Does NOT: flag padding or text-align on a dir="ltr" element (ps-/pe-,
#           text-start/end): those lay out the element's own contents, which
#           is usually why it is LTR (a phone or price input). Does not see a
#           className built in a helper, or dir passed through a prop.
# Fix:      keep the class on the element and put dir="ltr" on what it holds:
#           <span className="ms-2"><bdi dir="ltr">{date}</bdi></span>.
# Related:  .claude/rules/rtl.md, rtl-logical-props-guard.sh (physical
#           classes; this one is the logical class on the wrong direction).
# History:  MEH-4605 (12/12): the group-buy discount pill (dir="ltr" +
#           start-3) sat in the same corner as «המחיר נפתח!» on every card,
#           and a review's date (dir="ltr" + ms-2) touched the reviewer's name.
#           23/12: the same date bug lived on in the owner's reviews page,
#           because pages named page.js were not scanned.
#
#   bash scripts/checks/ltr-placement-guard.sh --self-test
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

scan() {
  python3 - "$@" <<'PY'
import re, sys
TAG = re.compile(r'<[A-Za-z][\w.]*\b(?:[^<>{}]|\{[^{}]*\}|\{`[^`]*`\})*?\bdir="ltr"(?:[^<>{}]|\{[^{}]*\}|\{`[^`]*`\})*?/?>', re.S)
CLS = re.compile(r'className=(?:"([^"]*)"|\{`([^`]*)`\}|\{"([^"]*)"\})')
BAD = re.compile(r'(?<![\w-])-?(?:(?:[\w-]+:)*)(?:start|end|ms|me)-[\w\[\]./-]+')
bad = 0
for path in sys.argv[1:]:
    try:
        src = open(path, encoding="utf-8").read()
    except OSError as exc:
        print(f"{path}: cannot read source ({exc})", file=sys.stderr)
        bad += 1
        continue
    for m in TAG.finditer(src):
        tag = m.group(0)
        c = CLS.search(tag)
        if not c:
            continue
        classes = next(g for g in c.groups() if g is not None)
        hits = [h for h in (t for t in classes.split()) if BAD.fullmatch(h.split(":")[-1].lstrip("!"))]
        if hits:
            line = src[: m.start()].count("\n") + 1
            print(f"{path}:{line}: dir=\"ltr\" with {' '.join(hits)} (resolves to the left side on a Hebrew page)")
            bad += 1
print(f"ltr-placement-guard: {bad} element(s)")
sys.exit(1 if bad else 0)
PY
}

list_sources() { # dirs… → NUL-separated files to scan; .js too: the app's page.js files hold JSX
  find "$@" \( -name node_modules -o -name __tests__ \) -prune \
    -o \( -name '*.js' -o -name '*.jsx' -o -name '*.tsx' \) -print0
}

self_test() {
  local tmp; tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  local fails=0
  check() { # name want(PASS|FAIL) content
    printf '%s\n' "$3" >"$tmp/a.jsx"
    local got=PASS
    scan "$tmp/a.jsx" >/dev/null || got=FAIL
    if [ "$got" != "$2" ]; then echo "SELF-TEST FAIL: $1 (want $2, got $got)"; fails=$((fails + 1)); fi
  }
  check "offset on an ltr pill"        FAIL '<span dir="ltr" className="absolute top-3 start-3">-5%</span>'
  check "margin on an ltr date"        FAIL $'<span\n  className="ms-2 text-sm"\n  dir="ltr"\n>{d}</span>'
  check "class before dir, template"   FAIL '<a className={`me-1 ${x}`} dir="ltr">x</a>'
  check "responsive variant"           FAIL '<span dir="ltr" className="md:end-4">x</span>'
  check "negative offset"              FAIL '<i dir="ltr" className="-start-2" />'
  check "dir on the inner bdi"         PASS '<span className="ms-2"><bdi dir="ltr">{d}</bdi></span>'
  check "padding/text-align on input"  PASS '<input dir="ltr" className="ps-3 pe-10 text-end" />'
  check "rtl element with offset"      PASS '<span className="absolute start-3">x</span>'
  check "word containing end-"         PASS '<span dir="ltr" className="trend-up">x</span>'
  # Anchored to the real repo: the fixed pill must stay clean.
  scan "$ROOT/frontend/app/[locale]/group-buys/GroupBuysClient.jsx" >/dev/null \
    || { echo "SELF-TEST FAIL: GroupBuysClient.jsx should be clean"; fails=$((fails + 1)); }
  if scan "$tmp/missing.jsx" >/dev/null 2>&1; then
    echo "SELF-TEST FAIL: missing source was treated as clean"; fails=$((fails + 1))
  fi
  # 23/12: page.js files were not scanned, and the reviews page's date bug got by.
  mkdir "$tmp/src"; touch "$tmp/src/page.js" "$tmp/src/b.jsx" "$tmp/src/c.tsx" "$tmp/src/d.css"
  local listed; listed="$(list_sources "$tmp/src" | tr '\0' '\n' | grep -c .)"
  if [ "$listed" != 3 ]; then echo "SELF-TEST FAIL: page.js, jsx and tsx are scanned (listed $listed of 3)"; fails=$((fails + 1)); fi
  if [ "$fails" -ne 0 ]; then echo "ltr-placement-guard self-test: $fails failure(s)"; return 1; fi
  echo "ltr-placement-guard self-test: 12 cases passed"
}

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi

self_test >/dev/null || { echo "ltr-placement-guard: self-test failed, run is void"; self_test; exit 1; }
paths="$(mktemp)"
trap 'rm -f "$paths"' EXIT
list_sources "$ROOT/frontend/app" "$ROOT/frontend/components" > "$paths"
mapfile -d '' -t FILES < "$paths"
scan "${FILES[@]}"
