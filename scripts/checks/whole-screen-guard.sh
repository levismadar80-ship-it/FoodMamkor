#!/usr/bin/env bash
#
# Module:   whole-screen-guard.sh
# Purpose:  A pull request that changes a screen says that the whole screen was
#           checked, and why pages were photographed by hand.
#           1. `Screen order:` with the order of the parts, `said twice:` (what
#              the screen says or offers twice, or none) and `removed:` (what
#              went, or none). Or `Screen order: n/a — <reason>`.
#           2. When the `Screenshots:` link is not the CI artifact: a line
#              `Own pictures: <what the CI pictures do not show>`.
# Touches:  nothing — reads the PR body and the changed-file list. In CI it may
#           deepen the base branch with `git fetch` (writes .git only).
# Does NOT: judge the answers: the CI `Visual review` reads the `Screen order:`
#           line next to the shots (item 15). Does not see a page that was
#           photographed and never linked. Warns until BLOCK_FROM, then blocks.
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
    frontend/app/*.jsx|frontend/app/*.tsx|frontend/app/*/page.js|frontend/components/*.jsx|frontend/components/*.tsx) return 0 ;;
  esac
  return 1
}

# problems BODY — one line per thing that is missing; nothing when all is there.
problems() {
  python3 -c '
import re, sys
body = re.sub(r"<!--.*?-->", "", sys.stdin.read(), flags=re.S)
body = re.sub(r"^(```|~~~).*?^\1", "", body, flags=re.S | re.M)
NA = re.compile(r"n/?a\s*[—–:,-]+\s*\S.{2,}", re.I | re.S)

def values(label):
    """Every «label: …» entry, wrapped lines included, up to a blank line, a new item or a new label."""
    out, cur = [], None
    for raw in body.splitlines():
        line = re.sub(r"^\s*(?:[-*]\s+)?", "", raw).replace("**", "").strip()
        start = re.match(re.escape(label) + r":\s*(.*)$", line, re.I)
        if start:
            cur = [start[1]]
            out.append(cur)
        elif not line or re.match(r"\s*([-*]\s|#)", raw) or re.match(r"(?!said twice|removed)[A-Z][\w -]{2,30}:\s", line):
            cur = None
        elif cur is not None:
            cur.append(line)
    return [" ".join(v).strip() for v in out if " ".join(v).strip()]

def order_ok(v):
    if NA.match(v):
        return True
    named = lambda k: re.search(k + r":\s*[^\s;.,<]", v, re.I)
    first = re.split(r"(?:said twice|removed):", v, flags=re.I)[0].strip(" ;.,")
    return bool(first and named("said twice") and named("removed"))

if not any(order_ok(v) for v in values("Screen order")):
    print("no full `Screen order: <the parts in order>; said twice: <what, or none>; removed: <what, or none>` line, or `Screen order: n/a — <reason>` (docs/DESIGN.md «Screen order»)")

links = [u for v in values("Screenshots") for u in re.findall(r"https://[^\s)\]>]+", v)]
ci = [u for u in links if re.match(r"https://github\.com/[^/]+/[^/]+/actions/runs/\d+", u)]
own = [v for v in values("Own pictures") if len(v) > 3 and not re.fullmatch(r"(n/?a|none|no|yes)\W*", v, re.I)]
if len(links) > len(ci) and not own:
    print("`Screenshots:` links pictures that CI did not take, with no `Own pictures: <what the CI pictures do not show>` line; the `PR screenshots` job already takes the changed pages at 390 and 1280 (docs/STANDING_RULES.md «A page is not photographed twice»)")
' <<<"$1"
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
  if ! found="$(problems "$body")"; then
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
    out="$(WHOLE_SCREEN_PR_BODY="$3" WHOLE_SCREEN_CHANGED="$4" run)"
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
  check "CI pictures → ok"                   "OK — the PR body" "$good"$'\n'"Screenshots: $ci (390 and 1280)" "$ui"
  check "own pictures, no reason → warns"    "CI did not take" "$good"$'\n'"Screenshots: $drive" "$ui"
  check "CI and own, no reason → warns"      "CI did not take" "$good"$'\n'"Screenshots: $ci , $drive" "$ui"
  check "own pictures with a reason → ok"    "OK — the PR body" "$good"$'\n'"Screenshots: $drive"$'\n'"Own pictures: the sheet after a tap" "$ui"
  check "«Own pictures: none» → warns"       "CI did not take" "$good"$'\n'"Screenshots: $drive"$'\n'"Own pictures: none" "$ui"
  check "an address in the app folder"       "WARNING" "" "frontend/app/[locale]/events/page.js"
  check "a helper file → ok"                 "no screen file" "" "frontend/components/ui/link-look.js"
  check "test-only → ok"                     "no screen file" "" "frontend/components/__tests__/HubShell.test.jsx"
  check "backend-only → ok"                  "no screen file" "" "backend/app/routers/rescue.py"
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
