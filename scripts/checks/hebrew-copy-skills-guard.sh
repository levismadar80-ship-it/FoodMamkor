#!/usr/bin/env bash
#
# Module:   hebrew-copy-skills-guard.sh
# Purpose:  WARN until BLOCK_FROM, BLOCKING from that date. A pull request that adds or changes Hebrew text in
#           frontend/messages/he.json must name both Hebrew-copy skills in its
#           `Skills:` line: hebrew-content-writer and clarify (workflow rule 43).
#           From COLD_BLOCK_FROM it must also carry a `Cold read:` line: a
#           reader that did not write the copy read every string of the
#           screen it sits on and explained each in its own words
#           (testing.md «Rule 5a», the cold read).
# Touches:  nothing — reads the PR body and the diff, writes only to stdout.
# Does NOT: prove the skills actually ran, or judge the copy. It makes the
#           question impossible to skip for user-facing Hebrew, which
#           skills-line-guard.sh (warn-only, any PR) does not. Text drafted
#           outside a PR (a doc, a card) is not seen here; the PR is the last
#           gate before users see it.
# Related:  scripts/checks/skills-line-guard.sh (same body reader),
#           scripts/checks/big-sites-guard.sh (same diff reader),
#           .claude/rules/workflow.md rule 43.
# History:  MEH-3176 follow-up, 18/11/2026: Hebrew copy for the tools
#           explanation was drafted without either skill; the skill pass
#           afterwards found 8 fixes. Sapir: «מה יקרה אם אני אשכח».
#           10/12/2026 (MEH-4124): the pricing calculator passed both skills
#           and still shipped «כמה יחידות יוצאות ממנה» and «לאן הולך המחיר».
#           The skills let the author check herself; the author cannot see
#           what her own words leave out. The `Cold read:` line was added.
#           28/12/2026 (MEH-4467): «אפשר לבטל הזמנה?» shipped to review with a
#           `Cold read:` line its own author wrote, and Sapir sent it back. The
#           line now names a separate reader and how many strings were judged
#           (COPY_STYLE.md §10).
#
# Overrides for local runs and the self-test:
#   HEBREW_COPY_PR_BODY  — the PR body
#   HEBREW_COPY_ADDED    — the added lines of he.json (as `git diff` prints them)

set -uo pipefail

HE_FILE="frontend/messages/he.json"
REQUIRED_SKILLS="hebrew-content-writer clarify"
# Warn-only while the v1.5.6 train (~50 open PRs, many touching he.json) lands;
# the switch to blocking is a date in code, so nobody has to remember it.
# Override for the self-test: HEBREW_COPY_TODAY (YYYY-MM-DD, Israel date).
BLOCK_FROM="2026-11-22"
# The cold-read line: warn for a week while open PRs catch up, then block.
COLD_BLOCK_FROM="2026-12-17"
# Who judged, and how many strings: warn while the PRs open on 28/12 land.
JUDGE_BLOCK_FROM="2026-12-31"

. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "hebrew-copy-skills-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

today_il() {
  if [ -n "${HEBREW_COPY_TODAY:-}" ]; then echo "$HEBREW_COPY_TODAY"; return; fi
  TZ=Asia/Jerusalem date +%F
}

pr_body() {
  if [ -n "${HEBREW_COPY_PR_BODY+x}" ]; then printf '%s\n' "$HEBREW_COPY_PR_BODY"; return 0; fi
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 -c '
import json, sys
ev = json.load(open(sys.argv[1], encoding="utf-8"))
pr = ev.get("pull_request")
if pr is None: sys.exit(1)
print(pr.get("body") or "")
' "$ev" 2>/dev/null
}

# added_he_lines — prints the added lines of he.json. Returns 0 (lines may be
# none), 1 (no base configured: not a PR diff), 2 (git could not produce the
# diff: bad ref, shallow history). 2 must never read as "nothing changed".
added_he_lines() {
  if [ -n "${HEBREW_COPY_ADDED+x}" ]; then printf '%s\n' "$HEBREW_COPY_ADDED"; return 0; fi
  local range diff
  if [ -n "${HEBREW_COPY_RANGE:-}" ]; then
    range="$HEBREW_COPY_RANGE"
  else
    [ -n "${GITHUB_BASE_REF:-}" ] || return 1
    git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
    git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
    range="origin/$GITHUB_BASE_REF...HEAD"
  fi
  diff="$(git diff --unified=0 "$range" -- "$HE_FILE" 2>/dev/null)" || return 2
  printf '%s\n' "$diff" | { grep -E '^\+' || true; } | { grep -vE '^\+\+\+' || true; }
}

# has_hebrew — stdin has at least one Hebrew letter.
has_hebrew() { python3 -c 'import re,sys; sys.exit(0 if re.search("[\u05d0-\u05ea]", sys.stdin.read()) else 1)'; }

# skills_block — the body's Skills: line plus any list lines under it (up to a
# blank line or a heading), lower-cased.
skills_block() {
  awk 'BEGIN{IGNORECASE=1}
    /^[[:space:]]*([-*][[:space:]]+)?(\*\*)?[Ss][Kk][Ii][Ll][Ll][Ss]:/ {on=1; print; next}
    on && (/^[[:space:]]*$/ || /^#/) {on=0}
    on {print}' | tr '[:upper:]' '[:lower:]'
}

# names_skill BLOCK SKILL — the skill as a whole word (not inside another word).
names_skill() { grep -qE "(^|[^a-z0-9-])$2([^a-z0-9-]|\$)" <<<"$1"; }

# has_cold_read — the body has a `Cold read:` line with at least a few words
# after it (a bare «Cold read:» or «Cold read: n/a» is not a read).
has_cold_read() {
  grep -iqE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?cold read:(\*\*)?[[:space:]]*[^[:space:]].{9,}' <<<"$1" \
    && ! grep -iqE '^[[:space:]]*([-*][[:space:]]+)?(\*\*)?cold read:(\*\*)?[[:space:]]*n/?a([[:space:]]|$)' <<<"$1"
}

# cold_read_entry — the `Cold read:` line and the lines it wraps onto, joined.
cold_read_entry() {
  awk '
    tolower($0) ~ /^[[:space:]]*([-*][[:space:]]+)?(\*\*)?cold read:/ { on=1; print; next }
    on && (/^[[:space:]]*$/ || /^[[:space:]]*([-*][[:space:]]+)?(\*\*)?[A-Z\/][A-Za-z \/-]*:/) { on=0 }
    on { print }' <<<"$1" | tr '\n' ' '
}

# names_a_judge — the entry names a reader who is not the author, and says how
# many of the new strings were judged (COPY_STYLE.md §10).
names_a_judge() {
  local cr
  cr="$(cold_read_entry "$1")"
  grep -iqE '(subagent|separate reader|another thread|sapir)' <<<"$cr" \
    && grep -iqE '[0-9]+ ([a-z-]+ ){0,3}judged' <<<"$cr"
}

# leaves_findings_uncarded — the `Cold read:` entry (its line and the lines it
# wraps onto) puts a finding off and names no card that holds it. The PR's own
# `Closes` card does not count: it closes with this PR (MEH-4844).
leaves_findings_uncarded() {
  local cr own card
  cr="$(cold_read_entry "$1")"
  grep -iqE '(^|[^0-9])[1-9][0-9]* ([a-z-]+ ){0,4}(left|deferred|postponed|not fixed)([^a-z]|$)|(for|in|to) (a|the) (later|next|follow[ -]?up)([^a-z]|$)' <<<"$cr" || return 1
  own="$(grep -ioE 'closes MEH-[0-9]+' <<<"$1" | grep -oE 'MEH-[0-9]+')"
  while read -r card; do
    [ -n "$card" ] && ! grep -qxF -- "$card" <<<"$own" && return 1
  done < <(grep -oE 'MEH-[0-9]+' <<<"$cr")
  return 0
}

# check — 0 clean or not applicable, 1 violation.
check() {
  local body added line missing="" s rc
  if ! body="$(pr_body)"; then
    echo "hebrew-copy-skills-guard: skipped — not a pull request (no PR body to read)"
    return 0
  fi
  # A release PR (staging → main) carries every merged PR's copy; each of
  # those was checked on its own. Dependabot never writes copy.
  case "${HEBREW_COPY_HEAD:-${GITHUB_HEAD_REF:-}}" in
    dependabot/*) echo "hebrew-copy-skills-guard: skipped — dependabot PR"; return 0 ;;
    staging) [ "${HEBREW_COPY_BASE:-${GITHUB_BASE_REF:-}}" = "main" ] \
               && { echo "hebrew-copy-skills-guard: skipped — release PR (staging → main)"; return 0; } ;;
  esac
  added="$(added_he_lines)"; rc=$?
  if [ "$rc" -eq 1 ]; then
    echo "hebrew-copy-skills-guard: skipped — no base branch to diff against"
    return 0
  fi
  if [ "$rc" -eq 2 ]; then
    if [[ "$(today_il)" < "$BLOCK_FROM" ]]; then
      echo "::warning::hebrew-copy-skills-guard WARNING: could not read the $HE_FILE diff against the base"
      return 0
    fi
    echo "$HE_FILE: could not read the diff against the base branch — the guard cannot tell whether Hebrew changed."
    return 1
  fi
  if ! printf '%s\n' "$added" | has_hebrew; then
    echo "hebrew-copy-skills-guard: OK — no Hebrew text added or changed in $HE_FILE"
    return 0
  fi
  line="$(printf '%s\n' "$body" | skills_block)"
  if grep -qE 'skills:[*[:space:]]*none fit' <<<"$line"; then line=""; fi
  for s in $REQUIRED_SKILLS; do
    names_skill "$line" "$s" || missing="$missing $s"
  done
  if [ -z "$missing" ]; then
    if has_cold_read "$body"; then
      if leaves_findings_uncarded "$body"; then
        echo "$HE_FILE: the 'Cold read:' line leaves findings for later and names no card."
        echo "  Fix them here, or open a Linear card today and write its number on the line:"
        echo "  'Cold read: fresh subagent, /terms, 50 strings, 2 fixed, 9 left for MEH-4843'."
        return 1
      fi
      if ! names_a_judge "$body"; then
        if [[ "$(today_il)" < "$JUDGE_BLOCK_FROM" ]]; then
          echo "::warning::hebrew-copy-skills-guard WARNING (blocking from $JUDGE_BLOCK_FROM): the 'Cold read:' line does not say which separate reader judged the new strings, and how many"
          return 0
        fi
        echo "$HE_FILE: the 'Cold read:' line does not say which separate reader judged the new strings, and how many."
        echo "  Whoever wrote the words does not judge them (docs/COPY_STYLE.md §10). Then write e.g."
        echo "  'Cold read: fresh Sonnet subagent, business page, 14 strings read, 2 judged, 1 rewritten'."
        return 1
      fi
      echo "hebrew-copy-skills-guard: OK — Hebrew copy changed, both skills named, cold read recorded"
      return 0
    fi
    if [[ "$(today_il)" < "$COLD_BLOCK_FROM" ]]; then
      echo "::warning::hebrew-copy-skills-guard WARNING (blocking from $COLD_BLOCK_FROM): $HE_FILE Hebrew text changed, no 'Cold read:' line"
      return 0
    fi
    echo "$HE_FILE: Hebrew text added or changed, but the PR body has no 'Cold read:' line."
    echo "  A reader that did not write the copy reads every string of the screen (not only the new ones),"
    echo "  without the code, and explains each in its own words (testing.md «Rule 5a»). Then write e.g."
    echo "  'Cold read: fresh subagent, /guides/pricing calculator, 96 strings, 14 fixed'."
    return 1
  fi
  if [[ "$(today_il)" < "$BLOCK_FROM" ]]; then
    echo "::warning::hebrew-copy-skills-guard WARNING (blocking from $BLOCK_FROM): $HE_FILE Hebrew text changed, Skills: line missing:$missing"
    return 0
  fi
  echo "$HE_FILE: Hebrew text added or changed, but the PR body's Skills: line is missing:$missing"
  echo "  Run the skill(s) on the new copy (workflow rule 43), then write e.g."
  echo "  'Skills: hebrew-content-writer, clarify' in the PR body."
  return 1
}

self_test() {
  local status=0
  run_case() {
    local name="$1" expect="$2" body="$3" added="$4" got rc
    GITHUB_HEAD_REF= GITHUB_BASE_REF= HEBREW_COPY_TODAY="${CASE_TODAY:-$BLOCK_FROM}" HEBREW_COPY_PR_BODY="$body" HEBREW_COPY_ADDED="$added" check >/dev/null 2>&1; rc=$?
    got=PASS; [ "$rc" -ne 0 ] && got=FAIL
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  local he='+      "title": "קבוצות רכישה",'
  local en_only='+      "id": "group_buys",'
  echo "hebrew-copy-skills-guard --self-test"
  run_case "Hebrew added, both skills"          PASS $'Skills: hebrew-content-writer, clarify\n' "$he"
  run_case "Hebrew added, bold bullet line"     PASS $'- **Skills:** Clarify, Hebrew-Content-Writer\n' "$he"
  run_case "Hebrew added, no Skills line"       FAIL $'Summary only\n' "$he"
  HEBREW_COPY_HEAD=staging HEBREW_COPY_BASE=main run_case "release PR staging → main skipped" PASS $'Summary only\n' "$he"
  HEBREW_COPY_HEAD=staging HEBREW_COPY_BASE=staging run_case "head staging into staging still checked" FAIL $'Summary only\n' "$he"
  HEBREW_COPY_HEAD=dependabot/npm/x run_case "dependabot PR skipped" PASS $'Summary only\n' "$he"
  run_case "Hebrew added, only one skill"       FAIL $'Skills: hebrew-content-writer\n' "$he"
  run_case "Hebrew added, skills named in prose" FAIL $'We ran hebrew-content-writer and clarify.\n' "$he"
  run_case "Hebrew added, none fit"             FAIL $'Skills: none fit — rename\n' "$he"
  run_case "no Hebrew in added lines"           PASS $'no skills line\n' "$en_only"
  run_case "he.json untouched"                  PASS $'no skills line\n' ""
  run_case "skills as a list under the line"   PASS $'Skills:\n- hebrew-content-writer\n- clarify\n\nCloses MEH-1\n' "$he"
  run_case "none fit that names the skills"     FAIL $'Skills: none fit — did not run hebrew-content-writer or clarify\n' "$he"
  run_case "skill name inside another word"     FAIL $'Skills: not-hebrew-content-writer, clarifying\n' "$he"
  CASE_TODAY="2026-11-21" run_case "day before BLOCK_FROM warns only" PASS $'Summary only\n' "$he"
  CASE_TODAY="$BLOCK_FROM" run_case "on BLOCK_FROM it blocks"          FAIL $'Summary only\n' "$he"
  local cr=$'Skills: hebrew-content-writer, clarify\nCold read: fresh subagent, calculator screen, 96 strings, 14 fixed\n'
  local sk=$'Skills: hebrew-content-writer, clarify\n'
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "skills + cold read on COLD_BLOCK_FROM" PASS "$cr" "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "skills, no cold read, blocks"           FAIL "$sk" "$he"
  CASE_TODAY="2026-12-16"       run_case "no cold read the day before warns only" PASS "$sk" "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "bare 'Cold read:' is not a read"        FAIL "$sk"$'Cold read:\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "'Cold read: n/a' is not a read"         FAIL "$sk"$'Cold read: n/a — copy only\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "findings put off with no card"          FAIL "$sk"$'Cold read: fresh subagent, 50 strings, 2 fixed, 9 left for a follow-up\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "put off on a wrapped line"              FAIL "$sk"$'Cold read: fresh subagent, 50 strings,\n  9 pre-existing findings left for later\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "put off to the card this PR closes"     FAIL "$sk"$'Cold read: 50 strings, 9 left for MEH-1\n\nCloses MEH-1\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "nothing left is not a deferral"         PASS "$sk"$'Cold read: fresh subagent, 50 strings, 14 fixed, none left, no follow-up needed\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "findings put off to a card"             PASS "$sk"$'Cold read: fresh subagent, 50 strings, 2 fixed, 9 left for MEH-4843\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "bold bullet cold read"                  PASS "$sk"$'- **Cold read:** fresh subagent, 12 strings, none fixed\n' "$he"
  local jd=$'Skills: hebrew-content-writer, clarify\nCold read: '
  CASE_TODAY="2026-12-30"        run_case "no judge the day before warns only"    PASS "$jd"$'the answer read alone says yes, where, until when\n' "$he"
  CASE_TODAY="$JUDGE_BLOCK_FROM" run_case "the author's own read, blocks"         FAIL "$jd"$'the answer read alone says yes, where, until when\n' "$he"
  CASE_TODAY="$JUDGE_BLOCK_FROM" run_case "a reader, nothing judged, blocks"      FAIL "$jd"$'fresh subagent, 14 strings, 1 fixed\n' "$he"
  CASE_TODAY="$JUDGE_BLOCK_FROM" run_case "judged, no reader named, blocks"       FAIL "$jd"$'14 strings read, 2 judged, 1 fixed\n' "$he"
  CASE_TODAY="$JUDGE_BLOCK_FROM" run_case "a separate reader judged"              PASS "$jd"$'fresh Sonnet subagent, business page,\n  14 strings read, 2 judged, 1 fixed\n' "$he"
  CASE_TODAY="$COLD_BLOCK_FROM" run_case "no Hebrew, no cold read needed"         PASS $'no lines\n' "$en_only"
  # Anchored to the real file: a line taken from the current he.json must count as Hebrew.
  local real
  real="+$(python3 -c 'import re,sys
for l in open(sys.argv[1], encoding="utf-8"):
    if re.search("[\u05d0-\u05ea]", l): print(l.rstrip("\n")); break' "$HE_FILE" 2>/dev/null)"
  if [ "$real" = "+" ]; then echo "  [XX] real-file anchor: no Hebrew line found in $HE_FILE"; status=1
  else run_case "real he.json line, no Skills line" FAIL $'Summary\n' "$real"; fi
  # The real diff reader, against a throw-away repo (no override of the lines).
  local tmp rc out
  tmp="$(mktemp -d)"
  (
    cd "$tmp" && git init -q && mkdir -p frontend/messages &&
    printf '{\n  "a": "x"\n}\n' > frontend/messages/he.json &&
    git -c user.email=t@t -c user.name=t add . && git -c user.email=t@t -c user.name=t commit -qm base &&
    printf '{\n  "a": "x",\n  "b": "שלום"\n}\n' > frontend/messages/he.json &&
    git -c user.email=t@t -c user.name=t commit -qam change
  ) >/dev/null 2>&1
  out="$(cd "$tmp" && HEBREW_COPY_RANGE="HEAD~1...HEAD" added_he_lines)"; rc=$?
  if [ "$rc" -eq 0 ] && printf '%s\n' "$out" | has_hebrew; then echo "  [ok] real git diff reader sees the added Hebrew line"
  else echo "  [XX] real git diff reader: rc=$rc, Hebrew not seen"; status=1; fi
  (cd "$tmp" && HEBREW_COPY_RANGE="nonexistent...HEAD" added_he_lines >/dev/null); rc=$?
  if [ "$rc" -eq 2 ]; then echo "  [ok] unreadable diff reports an error, not 'no change'"
  else echo "  [XX] unreadable diff returned rc=$rc, expected 2"; status=1; fi
  out="$(cd "$tmp" && HEBREW_COPY_RANGE="nonexistent...HEAD" HEBREW_COPY_TODAY="$BLOCK_FROM" HEBREW_COPY_PR_BODY=x check)"; rc=$?
  if [ "$rc" -eq 1 ]; then echo "  [ok] unreadable diff blocks from BLOCK_FROM"
  else echo "  [XX] unreadable diff did not block (rc=$rc)"; status=1; fi
  rm -rf "$tmp"
  return "$status"
}

case "${1:-}" in
  --self-test) self_test; exit $? ;;
  *) check; exit $? ;;
esac
