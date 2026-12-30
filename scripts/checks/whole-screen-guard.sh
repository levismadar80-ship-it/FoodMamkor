#!/usr/bin/env bash
#
# Module:   whole-screen-guard.sh
# Purpose:  A pull request that changes a screen says that the whole screen was
#           checked, and why pages were photographed by hand. Two lines:
#           `Screen order:` with the order of the parts, `said twice:` (what
#           the screen says or offers twice, or none) and `removed:` (what
#           went, or none). Or `Screen order: n/a — <reason>`.
#           And when the `Screenshots:` link is not the CI artifact: a line
#           `Own pictures: <what the CI pictures do not show>`.
#           And when a page with a skeleton (docs/page-skeletons/) got another
#           order: the skeleton changed too, or `Skeleton: unchanged — <reason>`.
# Touches:  nothing — reads the PR body and the changed-file list. In CI it may
#           deepen the base branch with `git fetch` (writes .git only).
# Does NOT: judge the answers: the CI `Visual review` reads the `Screen order:`
#           line next to the shots (item 15). Does not prove a picture: a link
#           is read by its shape. That CI took pictures of this exact commit
#           is checked by the PR screenshots job. Does not see a page that
#           was photographed and never linked. Warns until BLOCK_FROM, then blocks.
# Related:  docs/DESIGN.md «Screen order», scripts/ci/visual-review.py item 15,
#           scripts/qa/discovery-sweep.mjs (does not shoot a page twice),
#           scripts/checks/pr-evidence-guard.sh (that a Screenshots link exists),
#           scripts/checks/real-data-guard.sh (the PR-body reading this mirrors).
# History:  MEH-4467, Sapir 28/12/2026: «למה אתה לא יודע לעשות את זה מראש ?»,
#           then «מאשרת תוסיף» and, on pictures, «אני רוצה שהדברים יאכפו מעבר
#           לזיכרון». Both were written rules that nothing checked.
#
# Inputs (for tests): WHOLE_SCREEN_PR_BODY, WHOLE_SCREEN_CHANGED (newline list).
# Otherwise: GITHUB_EVENT_PATH for the body, origin/$GITHUB_BASE_REF for the diff.
#
#   bash scripts/checks/whole-screen-guard.sh --self-test

set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "whole-screen-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

pr_body() {
  if [ -n "${WHOLE_SCREEN_PR_BODY+x}" ]; then printf '%s\n' "$WHOLE_SCREEN_PR_BODY"; return 0; fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None: sys.exit(1)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

changed_files() {
  if [ -n "${WHOLE_SCREEN_CHANGED+x}" ]; then printf '%s\n' "$WHOLE_SCREEN_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null
}

# Only files that draw: a .js helper or a stylesheet adds no part to a screen.
is_screen_file() {
  case "$1" in
    *__tests__*|*.test.*|*.spec.*|*.stories.*) return 1 ;;
    frontend/app/*/page.js|frontend/app/*/layout.js|frontend/app/*/template.js|frontend/app/*/loading.js|frontend/app/*/error.js|frontend/app/*/not-found.js|frontend/app/layout.js|frontend/app/not-found.js|frontend/app/global-error.js) return 0 ;;
    frontend/app/*.jsx|frontend/app/*.tsx|frontend/components/*.jsx|frontend/components/*.tsx) return 0 ;;
  esac
  return 1
}

# skeletons_missed FILES — the skeletons of the pages these files draw, that the PR did not touch.
# A change in components/ is not seen here: the visual review compares its pictures with the skeleton.
skeletons_missed() {
  python3 -c '
import re, sys
from pathlib import Path
files = sys.stdin.read().split("\n")
app = Path("frontend/app/[locale]")
owner = {}
for doc in Path("docs/page-skeletons").glob("*.md"):
    line = re.search(r"^Routes:(.*)$", doc.read_text(encoding="utf-8", errors="replace"), re.M) if doc.is_file() else None
    if line and doc.name != "README.md":
        owner.update(dict.fromkeys(re.findall(r"`(/[^`]*)`", line[1]), str(doc)))
missed = set()
for f in files:
    if not f.startswith(str(app) + "/") or re.match(r"(layout|template|loading|error|not-found)\.", Path(f).name):
        continue
    # The page a file belongs to is the nearest folder that has one.
    page = next((d for d in Path(f).parents if any(d.glob("page.[jt]s*"))), None)
    if page and app in (page, *page.parents):
        # A folder in round brackets is not part of the address.
        parts = [p for p in page.relative_to(app).parts if not p.startswith("(")]
        missed.add(owner.get("/" + "/".join(parts)))
print(" ".join(sorted(missed - {None} - set(files))))
' <<<"$(while IFS= read -r f; do
    case "$f" in docs/page-skeletons/*) echo "$f" ;; *) is_screen_file "$f" && echo "$f" ;; esac
  done <<<"$1")"
}

# problems BODY MISSED — one line per thing that is missing; nothing when all is there.
problems() {
  python3 -c '
import os, re, sys
missed = sys.argv[1]
body = re.sub(r"<!--.*?-->", "", sys.stdin.read(), flags=re.S)
body = re.sub(r"^(```|~~~).*?^\1", "", body, flags=re.S | re.M)
NA = re.compile(r"n/?a\s*[—–:,-]+\s*\S.{2,}", re.I | re.S)

ORDER_PART = re.compile(r"(said twice|removed)\s*:", re.I)

def values(label):
    """Every answer to «label»: its line (a ticked list item too) with the lines it wraps to, or the
    text under a heading of that name. A list below it belongs to it when the line itself is empty."""
    out, cur, heading = [], None, False
    for raw in body.splitlines():
        item = re.match(r"\s*[-*]\s+", raw)
        line = re.sub(r"^\s*(?:[-*]\s+)?(?:\[[xX]\]\s+)?", "", raw).replace("**", "").strip()
        title = re.match(r"\s{0,3}#{1,6}\s+(.*)$", raw)
        start = re.match(re.escape(label) + r":\s*(.*)$", line, re.I)
        if title or start:
            heading = bool(title)
            cur = None
            if start or re.fullmatch(re.escape(label) + r"\s*(\(.*\))?", title[1].strip(" :*#"), re.I):
                cur = [start[1]] if start else []
                out.append(cur)
        elif cur is None:
            continue
        elif not line:
            if any(cur) and not heading:
                cur = None
        elif not ORDER_PART.match(line) and (re.match(r"[A-Z][\w -]{2,30}:\s", line) or (item and any(cur) and not cur[-1].startswith("; ") and not heading)):
            cur = None
        else:
            cur.append(("; " if item or ORDER_PART.match(line) else "") + line)
    return [v for v in (" ".join(c).strip(" ;") for c in out) if v]

def order_ok(v):
    if NA.match(v):
        return True
    named = lambda k: re.search(k + r"\s*:\s*[^\s;.,<]", v, re.I)
    first = ORDER_PART.split(v)[0].strip(" ;.,")
    return bool(first and named("said twice") and named("removed"))

if not any(order_ok(v) for v in values("Screen order")):
    print("no full `Screen order: <the parts in order>; said twice: <what, or none>; removed: <what, or none>` line, or `Screen order: n/a — <reason>` (docs/DESIGN.md «Screen order»)")

moved = any(order_ok(v) and not NA.match(v) for v in values("Screen order"))
if missed and moved and not any(re.match(r"unchanged\s*[—–:,-]+\s*\S.{2,}", v, re.I) for v in values("Skeleton")):
    print(f"a page order that is not in its skeleton: change {missed} first (docs/page-skeletons/README.md), or write `Skeleton: unchanged — <reason>`")

links = [u for v in values("Screenshots") for u in re.findall(r"https://[^\s)\]>]+", v)]
# A run, a PR or its comment on GitHub, or an address of the site itself, or the PR footer, is not a picture taken by hand.
repo = re.escape(os.environ.get("GITHUB_REPOSITORY", "")) or r"[^/]+/[^/]+"
other = re.compile(r"(?i)https://(github\.com/" + repo + r"/(actions/runs|pull|issues)/\d+|([\w-]+\.)*mehamakor\.co\.il|claude\.com/claude-code|claude\.ai/code/)")
own = [v for v in values("Own pictures") if len(v) > 3 and not re.fullmatch(r"(n/?a|none|no|yes)\W*", v, re.I)]
if any(not other.match(u) for u in links) and not own:
    print("`Screenshots:` links pictures that CI did not take, with no `Own pictures: <what the CI pictures do not show>` line; the `PR screenshots` job already takes the changed pages at 390 and 1280 (docs/STANDING_RULES.md «A page is not photographed twice»)")
' "${2:-}" <<<"$1"
}

BLOCK_FROM="2027-01-04"
blocking_now() {
  local today="${GUARD_TODAY:-$(TZ=Asia/Jerusalem date +%F)}"
  [[ ! "$today" < "$BLOCK_FROM" ]]
}
release_or_bot() {  # staging → main release PRs and dependabot carry no evidence lines
  case "${GITHUB_HEAD_REF:-}" in
    dependabot/*) return 0 ;;
    staging) [ "${GITHUB_BASE_REF:-}" = "main" ] && return 0 ;;
  esac
  return 1
}

run() {
  local body files ui="" found f
  if ! body="$(pr_body)"; then
    echo "whole-screen-guard: skipped — not a pull request (no PR body to read)"
    return 0
  fi
  if ! files="$(changed_files)"; then
    echo "whole-screen-guard: skipped — no base branch to diff against"
    return 0
  fi
  while IFS= read -r f; do
    [ -n "$f" ] && is_screen_file "$f" && { ui="$f"; break; }
  done <<<"$files"
  if [ -z "$ui" ]; then
    echo "whole-screen-guard: OK — no screen file changed"
    return 0
  fi
  if release_or_bot; then
    echo "whole-screen-guard: skipped — release or dependabot PR"
    return 0
  fi
  if ! found="$(problems "$body" "$(skeletons_missed "$files")")"; then
    echo "whole-screen-guard: FAIL — could not read the PR body"
    return 1
  fi
  if [ -z "$found" ]; then
    echo "whole-screen-guard: OK — the PR body says how the whole screen was checked"
  elif blocking_now; then
    sed "s|^|whole-screen-guard: FAIL (blocking since $BLOCK_FROM) — $ui draws a screen, and the PR body has |" <<<"$found"
    return 1
  else
    sed "s|^|whole-screen-guard: WARNING (blocks from $BLOCK_FROM) — $ui draws a screen, and the PR body has |" <<<"$found"
  fi
  return 0
}

self_test() {
  local fails=0 out ui="frontend/components/HubShell.jsx"
  local good="Screen order: 1 title: where am I; 2 list: what is there; said twice: none; removed: the second button"
  local ci="https://github.com/o/r/actions/runs/123/artifacts/456" drive="https://drive.google.com/drive/folders/abc"
  check() { # name expected-substring body changed
    out="$(GITHUB_REPOSITORY="o/r" WHOLE_SCREEN_PR_BODY="$3" WHOLE_SCREEN_CHANGED="$4" run)"
    if grep -qF -- "$2" <<<"$out"; then echo "  ok   $1"; else echo "  FAIL $1 → $out"; fails=$((fails+1)); fi
  }
  echo "whole-screen-guard self-test:"
  check "no line → warns"                    "no full \`Screen order" "## What"$'\n'"x" "$ui"
  check "full line → ok"                     "OK — the PR body" "$good" "$ui"
  check "list item, bold → ok"               "OK — the PR body" "- **Screen order:** ${good#Screen order: }" "$ui"
  check "wrapped over lines → ok"            "OK — the PR body" $'Screen order: 1 title; 2 list;\nsaid twice: the price, kept on the card;\nremoved: none' "$ui"
  check "order without «said twice» → warns" "WARNING" "Screen order: title, list; removed: none" "$ui"
  check "order without «removed» → warns"    "WARNING" "Screen order: title, list; said twice: none" "$ui"
  check "empty «said twice» → warns"         "WARNING" "Screen order: title; said twice: ; removed: none" "$ui"
  check "the template's own words → warns"   "WARNING" "Screen order: <parts>; said twice: <what, or none>; removed: <what, or none>" "$ui"
  check "no parts → warns"                   "WARNING" "Screen order: said twice: none; removed: none" "$ui"
  check "n/a with a reason → ok"             "OK — the PR body" "Screen order: n/a — only a colour changed" "$ui"
  check "bare n/a → warns"                   "WARNING" "Screen order: n/a" "$ui"
  check "only inside a comment → warns"      "WARNING" "<!-- $good -->" "$ui"
  check "only inside a code block → warns"   "WARNING" '```'$'\n'"$good"$'\n''```' "$ui"
  check "a list under the line → ok"         "OK — the PR body" $'Screen order: 1 title; 2 list\n- said twice: none\n- removed: none' "$ui"
  check "capitalised lines → ok"             "OK — the PR body" $'Screen order: 1 title; 2 list\nSaid twice: none\nRemoved: the second button' "$ui"
  check "ticked item → ok"                   "OK — the PR body" "- [x] $good" "$ui"
  check "unticked item → warns"              "WARNING" "- [ ] $good" "$ui"
  check "heading → ok"                       "OK — the PR body" $'## Screen order\n\n1. title\n2. list\n\n- said twice: none\n- removed: none\n\n## Next' "$ui"
  check "the next heading ends it → warns"   "WARNING" $'## Screen order\n\ntitle, list\n\n## Notes\nsaid twice: none; removed: none' "$ui"
  check "own pictures under a heading"       "CI did not take" "$good"$'\n\n## Screenshots\n\n'"$drive" "$ui"
  check "own pictures, heading with a note"  "CI did not take" "$good"$'\n\n## Screenshots (390)\n\n'"$drive" "$ui"
  check "the PR footer is not a picture"     "OK — the PR body" "$good"$'\n\n## Screenshots\n\n'"$ci"$'\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nhttps://claude.ai/code/session_1' "$ui"
  check "own pictures on a ticked item"      "CI did not take" "$good"$'\n'"- [x] Screenshots: $drive" "$ui"
  check "own pictures as a list"             "CI did not take" "$good"$'\n'"Screenshots:"$'\n'"- $ci"$'\n'"- $drive" "$ui"
  check "the PR comment and the site → ok"   "OK — the PR body" "$good"$'\n'"Screenshots: https://github.com/o/r/pull/1#issuecomment-2 (of https://staging.mehamakor.co.il/cart)" "$ui"
  check "a layout in .js → warns"            "WARNING" "" "frontend/app/[locale]/layout.js"
  check "CI pictures → ok"                   "OK — the PR body" "$good"$'\n'"Screenshots: $ci (390 and 1280)" "$ui"
  check "a run of another repository → warns" "CI did not take" "$good"$'\n'"Screenshots: ${ci/o\/r/x\/y}" "$ui"
  check "own pictures, no reason → warns"    "CI did not take" "$good"$'\n'"Screenshots: $drive" "$ui"
  check "CI and own, no reason → warns"      "CI did not take" "$good"$'\n'"Screenshots: $ci , $drive" "$ui"
  check "own pictures with a reason → ok"    "OK — the PR body" "$good"$'\n'"Screenshots: $drive"$'\n'"Own pictures: the sheet after a tap" "$ui"
  check "«Own pictures: none» → warns"       "CI did not take" "$good"$'\n'"Screenshots: $drive"$'\n'"Own pictures: none" "$ui"
  check "an address in the app folder"       "WARNING" "" "frontend/app/[locale]/events/page.js"
  check "a helper file → ok"                 "no screen file" "" "frontend/components/ui/link-look.js"
  check "test-only → ok"                     "no screen file" "" "frontend/components/__tests__/HubShell.test.jsx"
  check "backend-only → ok"                  "no screen file" "" "backend/app/routers/rescue.py"
  local order_page="frontend/app/[locale]/order/[id]/OrderStatusClient.jsx" skel="docs/page-skeletons/order.md"
  check "an order page, skeleton not touched → warns" "change $skel first" "$good" "$order_page"
  check "the skeleton changed too → ok"      "OK — the PR body" "$good" "$order_page"$'\n'"$skel"
  check "a reason not to change it → ok"     "OK — the PR body" "$good"$'\n'"Skeleton: unchanged — it already has this order" "$order_page"
  check "«unchanged» with no reason → warns" "change $skel first" "$good"$'\n'"Skeleton: unchanged" "$order_page"
  check "nothing moved → ok"                 "OK — the PR body" "Screen order: n/a — only a colour changed" "$order_page"
  check "a helper beside the page → ok"      "OK — the PR body" "$good" "$ui"$'\n'"${order_page%/*}/helper.js"
  check "a page with no skeleton → ok"       "OK — the PR body" "$good" "frontend/app/[locale]/order/layout.js"
  # anchored to a real repo file, as testing.md asks
  if [ -f "$ui" ]; then echo "  ok   the file used above exists"; else echo "  FAIL real-file anchor missing"; fails=$((fails+1)); fi
  out="$(GUARD_TODAY=$BLOCK_FROM WHOLE_SCREEN_PR_BODY="x" WHOLE_SCREEN_CHANGED="$ui" run; echo "exit=$?")"
  if grep -qF "FAIL" <<<"$out" && grep -qF "exit=1" <<<"$out"; then echo "  ok   from BLOCK_FROM a missing line fails"; else echo "  FAIL blocking → $out"; fails=$((fails+1)); fi
  out="$(GITHUB_HEAD_REF=dependabot/npm/x GUARD_TODAY=$BLOCK_FROM WHOLE_SCREEN_PR_BODY="x" WHOLE_SCREEN_CHANGED="$ui" run; echo "exit=$?")"
  if grep -qF "exit=0" <<<"$out"; then echo "  ok   dependabot → skipped"; else echo "  FAIL dependabot → $out"; fails=$((fails+1)); fi
  out="$(unset WHOLE_SCREEN_PR_BODY; GITHUB_EVENT_PATH=/nonexistent run)"
  if grep -qF "skipped — not a pull request" <<<"$out"; then echo "  ok   no PR body → skipped, not OK"; else echo "  FAIL no-body → $out"; fails=$((fails+1)); fi
  [ "$fails" -eq 0 ] && echo "self-test passed" || { echo "self-test FAILED ($fails)"; return 1; }
}

cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
if [ "${1:-}" = "--self-test" ]; then GUARD_TODAY=2026-12-28 self_test; exit $?; fi
run
