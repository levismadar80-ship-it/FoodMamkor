#!/usr/bin/env bash
# Module:   guardrail-shrink-guard.sh
# Purpose:  FAIL a pull request that removes or weakens one of our protections
#           (a deny entry, a hook, a guard, a merge condition, a gate job, a
#           lint rule, a blocking date, a test file, a written rule) unless its body says so in
#           a `Guardrail change:` line.
#
#           Rule 32 («CC adds constraints, never removes one») had nothing
#           behind it before merge. The deny-list and the hooks may not load in
#           a cloud thread, and CODEOWNERS is not enforced: on 24/12/2026 both
#           rulesets had require_code_owner_review=false and 0 approvals, so a
#           PR could delete a guard and merge green with nobody told.
# Touches:  nothing. Reads the PR body and the two trees.
# Does NOT: prove Sapir agreed. The line is the author's own claim; what this
#           guard ends is the SILENT weakening, and the rule-5a reviewer checks
#           the claim. It does not see a guard rewritten to pass everything, or
#           a row added to a *-baseline file. It cannot stop a PR that deletes
#           this file as well.
# Related:  lib/guardrail_shrink.py (what counts), permissions-patch-guard.sh,
#           workflow-lint.yml, docs/audits/rules-enforcement.md, rule 32.
# History:  MEH-4467 (creation). Run on the 200 merges of 18/12-24/12: 11 would
#           have needed the line, 4 of them for a deny entry, a guard or a merge
#           condition. One of the 4 made a Mergify file pattern wider, which is
#           stricter: a changed pattern is always asked about.
#
# Accepted (case-insensitive, optional bullet or bold):
#   Guardrail change: <what and why> — Sapir <date> cmsg_<message id>   (level owner)
#   Guardrail change: <what and why>                            (level reason)
# A merge train is judged like any PR: its body carries its members' lines.
#
# Overrides for the self-test: SHRINK_BODY, SHRINK_BASE.

set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
LIB="$REPO_ROOT/scripts/checks/lib/guardrail_shrink.py"
# «Sapir» right before the id of a message, or a link that holds one. A date alone
# also fits «will ask Sapir 26/12», and any link fits any page.
SAPIR_RE='(sapir|ספיר)([][ ,:()./0-9`–—-]|at|message|card|IL|בשעה|הודעה|כרטיס)*(https://claude\.ai/code/[^ ]*)?cmsg_[A-Za-z0-9]{20,}'
# shellcheck source=lib/merge-queue-batch.sh
. "$REPO_ROOT/scripts/checks/lib/merge-queue-batch.sh"

pr_body() {
  if [ -n "${SHRINK_BODY+x}" ]; then printf '%s\n' "$SHRINK_BODY"; return 0; fi
  [ -r "${GITHUB_EVENT_PATH:-/nonexistent}" ] || return 1
  python3 -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None: sys.exit(1)
print(pr.get("body") or "")' "$GITHUB_EVENT_PATH" 2>/dev/null
}

# declared <body> — the text of every filled `Guardrail change:` line, outside
# HTML comments, so a template hint is not an answer.
declared() {
  python3 -c '
import re, sys
body = re.sub(r"<!--.*?-->", "", sys.argv[1], flags=re.S)
found = []
open_line = False
for line in body.splitlines():
    m = re.match(r"\s*(?:[-*]\s+)?(?:\*\*)?guardrail change:(?:\*\*)?\s*(.*)", line, re.I)
    if m:
        found.append(m.group(1).strip(" *")); open_line = True
    elif not line.strip() or re.match(r"\s*([-*#]|[\w`][\w` -]*:)", line):
        open_line = False
    elif open_line:  # a wrapped line belongs to the one above it
        found[-1] += " " + line.strip(" *")
for text in found:
    if len(re.findall(r"\w", text)) >= 8 and not re.match(r"(none|n/?a|pending|tbd|todo)\b", text, re.I):
        print(text)' "$1"
}

base_commit() {
  if [ -n "${SHRINK_BASE:-}" ]; then echo "$SHRINK_BASE"; return 0; fi
  if [ "${GITHUB_EVENT_NAME:-}" = "pull_request" ]; then
    # CI checks out the PR merge commit: its first parent is the base.
    if [ "$(git cat-file -p HEAD | grep -c '^parent ')" = "2" ]; then
      git rev-parse --verify --quiet 'HEAD^1^{commit}' && return 0
    fi
  fi
  git merge-base HEAD origin/staging 2>/dev/null
}

check() {
  local base found lines body rc
  if [ -n "${GITHUB_EVENT_NAME:-}" ] && [ "$GITHUB_EVENT_NAME" != "pull_request" ]; then
    echo "guardrail-shrink-guard: not a pull request — nothing to compare."; return 0
  fi
  if ! base="$(base_commit)"; then
    echo "guardrail-shrink-guard: cannot find the base commit, so nothing was compared. Failing instead of passing."
    return 1
  fi
  if ! found="$(python3 "$LIB" "$base" HEAD)"; then
    echo "guardrail-shrink-guard: the comparison did not run (message above). Failing instead of passing."
    return 1
  fi
  [ -n "$found" ] || { echo "guardrail-shrink-guard: OK — no protection got smaller."; return 0; }

  echo "This change makes a protection smaller:"
  awk -F'\t' '{print "  " $2 ":1: " $3 ($1 == "owner" ? "  [needs Sapir]" : "")}' <<<"$found"
  body="$(pr_body)"; rc=$?
  if [ "$rc" -ne 0 ]; then
    if [ "${GITHUB_EVENT_NAME:-}" = "pull_request" ]; then
      echo "guardrail-shrink-guard: the PR body could not be read."; return 1
    fi
    echo "WARNING: the PR body will need a 'Guardrail change:' line for this."; return 0
  fi
  lines="$(declared "$body")"
  if [ -z "$lines" ]; then
    echo "::error::guardrail-shrink-guard: add a line to the PR body: 'Guardrail change: <what got smaller and why>'. For the rows marked [needs Sapir], ask Sapir first and end the line with '— Sapir <date> cmsg_<message id>' (workflow rule 32). If it was not meant, put it back."
    return 1
  fi
  if grep -q '^owner' <<<"$found" && ! grep -qiE "$SAPIR_RE" <<<"$lines"; then
    echo "::error::guardrail-shrink-guard: a row marked [needs Sapir] is only ever Sapir's decision (workflow rule 32). The 'Guardrail change:' line must say when: '— Sapir <date> cmsg_<message id>'."
    return 1
  fi
  echo "guardrail-shrink-guard: OK — the PR body declares it: $(head -c 300 <<<"$lines")"
}

self_test() {
  local tmp ran=0 bad=0
  tmp="$(mktemp -d)"
  (
    cd "$tmp" && git init -q . && mkdir -p .claude/hooks scripts/checks/lib .github/workflows frontend/__tests__ backend tests
    printf '%s' '{"permissions":{"deny":["Bash(one)","Edit(two)","Edit(two)"]},"hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"a.sh"}]}]}}' >.claude/settings.json
    echo x >.claude/hooks/a.sh; echo y >scripts/checks/lib/h.py
    printf '#!/bin/bash\nBLOCK_FROM="2026-12-01"\nFIRST_PR_UNDER_RULE=100\n' >scripts/checks/g.sh; chmod +x scripts/checks/g.sh
    cat >.mergify.yml <<'YML'
queue_rules:
  - name: default
    queue_conditions:
      - base=staging
      - label!=do-not-merge
      - or:
          - author=dependabot[bot]
          - check-success=shots
      - or:
          - '-files~=^alembic/'
          - and:
              - check-success=copy
              - check-success=squawk
    merge_conditions:
      - check-success=CI gate  # why
      - check-success=E2E gate
pull_request_rules:
  - name: fallback
    conditions:
      - base=staging
YML
    printf 'jobs:\n  e2e-gate:\n    needs:\n      - build\n      # note\n      - pytest\n    steps:\n      - run: x\n' >.github/workflows/e2e.yml
    printf 'jobs:\n  full-checks:\n    needs: [build, pytest]\n    steps:\n      - run: |\n          need pytest "$R_PYTEST"\n  repo-guards:\n    steps:\n      - run: bash scripts/checks/run-all.sh\n' >.github/workflows/pr-checks.yml
    printf '/.claude/ @me\n' >.github/CODEOWNERS
    printf 'export default [{ rules: { "no-undef": "error", "max-lines": ["warn", 5] } }]\n' >frontend/eslint.config.mjs
    printf '[tool.ruff.lint]\nextend-select = ["PLR0911", "PLR0913", "C90"]\n[tool.ruff.lint.mccabe]\nmax-complexity = 10\n[tool.ruff.lint.per-file-ignores]\n"old.py" = ["C90"]\n' >backend/pyproject.toml
    mkdir -p .claude/rules docs/rules-history
    printf '# Rules\n\n- Never push to main without a word.\n- Ask first, then delete.\n' >.claude/rules/w.md
    printf '# Other\n\n- Keep the names of businesses out.\n' >.claude/rules/o.md
    printf '# list\nlaunch\tphrase one\nbinding\tphrase two\n' >scripts/checks/outreach-banned-phrases.txt
    printf '# why\nH Old heading\n' >docs/rules-history/RETIRED.txt
    printf '#!/bin/bash\nLIMIT=200\n' >scripts/checks/always-loaded-rules-cap-guard.sh
    mkdir -p frontend/lib
    printf 'export const REQUIRED_NAV = Object.freeze(["home", "map"]);\n' >frontend/lib/nav-registry.js
    seq 1 40 >frontend/__tests__/A.test.jsx; seq 50 90 >tests/test_b.py
    git add -A && git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -qm base && git tag base
  ) || { echo "self-test FAIL: could not build the sample repo"; return 1; }

  # scenario <name> <PASS|FAIL> <body> <shell that changes the sample repo> [text the output must hold]
  scenario() {
    local out rc got
    ran=$((ran + 1))
    out="$(
      cd "$tmp" || exit 9
      git checkout -q --detach base && eval "$4" && git add -A &&
        git -c user.name=t -c user.email=t@t -c commit.gpgsign=false commit -q --allow-empty -m change || exit 9
      GITHUB_EVENT_NAME=pull_request SHRINK_BASE=base SHRINK_BODY="$3" check 2>&1
    )"; rc=$?
    got=PASS; [ "$rc" -eq 0 ] || got=FAIL
    if [ "$rc" -eq 9 ] || [ "$got" != "$2" ] || ! grep -qF -- "${5:-}" <<<"$out"; then
      bad=$((bad + 1)); echo "  self-test FAIL: $1 — expected $2 with «${5:-}», got $got: $out"
    fi
  }
  local ok='Guardrail change: dead entry, the file is gone — Sapir 24/12 cmsg_012An1cYf6zVpChkmTfa5HWa'
  local cut="sed -i 's/\"Bash(one)\",//' .claude/settings.json"
  scenario "nothing changed" PASS "" ":" "no protection got smaller"
  scenario "protections added" PASS "" "sed -i 's/\"Edit(two)\"/\"Edit(two)\",\"Bash(x)\"/' .claude/settings.json; echo '#' >scripts/checks/new.sh; sed -i 's/2026-12-01/2026-11-01/' scripts/checks/g.sh" "no protection got smaller"
  scenario "deny entry removed" FAIL "" "$cut" "permissions.deny Bash(one)"
  scenario "deny entry removed, no date from Sapir" FAIL "Guardrail change: it was in the way of my work" "$cut" "only ever Sapir"
  scenario "deny entry removed, declared" PASS "$ok" "$cut" "declares it"
  scenario "a comment is not a declaration" FAIL "<!-- $ok -->" "$cut" "add a line"
  scenario "an empty answer is not a declaration" FAIL "Guardrail change: none, nothing really" "$cut" "add a line"
  scenario "nav button dropped from the required list" FAIL "" "sed -i 's/, \"map\"//' frontend/lib/nav-registry.js" "nav button map"
  scenario "nav button dropped, no date from Sapir" FAIL "Guardrail change: the header looks cleaner without it" "sed -i 's/, \"map\"//' frontend/lib/nav-registry.js" "only ever Sapir"
  scenario "nav button added to the required list" PASS "" "sed -i 's/\"map\"/\"map\", \"cart\"/' frontend/lib/nav-registry.js" "no protection got smaller"
  scenario "required nav list renamed away" FAIL "" "sed -i 's/REQUIRED_NAV/NAV/' frontend/lib/nav-registry.js" "nav button home"
  scenario "hook unplugged" FAIL "" "sed -i 's/\"command\":\"a.sh\"/\"command\":\"true\"/' .claude/settings.json" "a.sh"
  scenario "settings no longer parse" FAIL "$ok" "echo '{' >.claude/settings.json" "did not run"
  scenario "hook file deleted" FAIL "" "git rm -q .claude/hooks/a.sh" ".claude/hooks/a.sh"
  scenario "guard deleted" FAIL "" "git rm -q scripts/checks/g.sh" "scripts/checks/g.sh"
  scenario "guard moved out of the runner's reach" FAIL "" "git mv scripts/checks/g.sh scripts/g.sh" "scripts/checks/g.sh"
  scenario "guard not executable" FAIL "" "chmod -x scripts/checks/g.sh" "no longer executable"
  scenario "blocking date postponed" FAIL "" "sed -i 's/2026-12-01/2027-01-01/' scripts/checks/g.sh" "BLOCK_FROM"
  scenario "first PR under the rule raised" FAIL "" "sed -i 's/=100/=9000/' scripts/checks/g.sh" "100 -> 9000"
  scenario "merge condition removed" FAIL "" "sed -i '/check-success/d' .mergify.yml" "check-success=CI gate"
  scenario "merge condition only re-quoted" PASS "" "sed -i \"s/- check-success=CI gate  # why/- 'check-success = CI gate'/\" .mergify.yml" "no protection got smaller"
  scenario "job dropped from the gate" FAIL "" "sed -i '/- pytest/d' .github/workflows/e2e.yml" "e2e-gate needs pytest"
  scenario "owner line removed" FAIL "" ": >.github/CODEOWNERS" "owner line"
  scenario "lint rule downgraded" FAIL "" "sed -i 's/\"no-undef\": \"error\"/\"no-undef\": \"off\"/' frontend/eslint.config.mjs" "no-undef"
  scenario "lint rule downgraded, reason given" PASS "Guardrail change: no-undef is held by tsc since MEH-1" "sed -i 's/\"no-undef\": \"error\"/\"no-undef\": \"warn\"/' frontend/eslint.config.mjs" "declares it"
  scenario "ruff rule dropped" FAIL "" "sed -i 's/, \"C90\"//' backend/pyproject.toml" "C90"
  scenario "ruff file excused" FAIL "" "printf '\"a.py\" = [\"PLR\"]\n' >>backend/pyproject.toml" "ruff ignore PLR in a.py"
  scenario "mypy errors ignored" FAIL "" "printf '[[tool.mypy.overrides]]\nmodule = \"app.a\"\nignore_errors = true\n' >>backend/pyproject.toml" "mypy ignore_errors for app.a"
  scenario "test deleted" FAIL "" "git rm -q tests/test_b.py" "tests/test_b.py"
  scenario "test renamed" PASS "" "git mv tests/test_b.py tests/test_c.py" "no protection got smaller"
  # What the review of PR 7628 found: weakenings that passed in silence.
  scenario "Sapir named, but not approving" FAIL "Guardrail change: Sapir has not approved this, see MEH-4467" "$cut" "only ever Sapir"
  scenario "approval on the wrapped line" PASS $'Guardrail change: dead entry, the file is gone\n— Sapir 24/12 cmsg_012An1cYf6zVpChkmTfa5HWa' "$cut" "declares it"
  scenario "all hooks switched off" FAIL "" "sed -i 's/^{/{\"disableAllHooks\":true,/' .claude/settings.json" "disableAllHooks"
  scenario "permission prompts bypassed" FAIL "" "sed -i 's/\"deny\"/\"defaultMode\":\"bypassPermissions\",\"deny\"/' .claude/settings.json" "defaultMode"
  scenario "condition moved to an earlier stage" FAIL "" "sed -i '/E2E gate/d; s/^      - base=staging/&\n      - check-success=E2E gate/' .mergify.yml" "merge_conditions: check-success=E2E gate"
  scenario "condition wrapped in an or" FAIL "" "sed -i 's/^      - check-success=E2E gate/      - or:\n          - check-success=E2E gate\n          - base=staging/' .mergify.yml" "merge_conditions: check-success=E2E gate"
  scenario "one more author let through" FAIL "" "sed -i 's/^          - author=.*/&\n          - author=someone/' .mergify.yml" "check-success=shots"
  scenario "file pattern neutered" FAIL "" "sed -i 's,alembic/,nothing/,' .mergify.yml" "alembic"
  scenario "job dropped from Full checks" FAIL "" "sed -i 's/, pytest\]/]/' .github/workflows/pr-checks.yml" "full-checks needs pytest"
  scenario "Full checks stops counting a result" FAIL "" "sed -i '/need pytest/s/need.*/true/' .github/workflows/pr-checks.yml" "full-checks counts pytest"
  scenario "guards run, failure ignored" FAIL "" "sed -i 's/run-all.sh/run-all.sh || true/' .github/workflows/pr-checks.yml" "repo guards run"
  scenario "gate job switched off" FAIL "" "sed -i 's/^  e2e-gate:/&\n    if: false/' .github/workflows/e2e.yml" "e2e-gate is switched on"
  scenario "gate step may fail" FAIL "" "sed -i 's/^      - run: x/&\n        continue-on-error: true/' .github/workflows/e2e.yml" "continue-on-error"
  scenario "blocking date renamed away" FAIL "" "sed -i 's/BLOCK_FROM=.*/HOLD=2099 # warn/' scripts/checks/g.sh" "blocking date gone"
  scenario "test moved where no run collects it" FAIL "" "git mv tests/test_b.py tests/b.py" "no test run collects"
  scenario "guard helper deleted" FAIL "" "git rm -q scripts/checks/lib/h.py" "scripts/checks/lib/h.py"
  scenario "eslint folder ignored" FAIL "" "sed -i 's/\[{ rules/[{ ignores: [\"app\/**\"] }, { rules/' frontend/eslint.config.mjs" "eslint skips app"
  scenario "eslint rule off for some files" FAIL "" "sed -i 's/}]$/}, { rules: { \"no-undef\": \"off\" } }]/' frontend/eslint.config.mjs" "off in one more place"
  scenario "eslint limit raised" FAIL "" "sed -i 's/\"warn\", 5/\"warn\", 99/' frontend/eslint.config.mjs" "limit raised 5 -> 99"
  scenario "ruff limit raised" FAIL "" "sed -i 's/= 10/= 99/' backend/pyproject.toml" "max-complexity 10 -> 99"
  scenario "ruff folder excluded" FAIL "" "sed -i '1i [tool.ruff]\nextend-exclude = [\"app\"]' backend/pyproject.toml" "ruff skips app"
  scenario "mypy strict off" FAIL "" "printf '[tool.mypy]\nstrict = false\n' >>backend/pyproject.toml" "strict = false"
  # And the harmless edits it turned red.
  scenario "doubled deny entry removed" PASS "" "sed -i 's/,\"Edit(two)\"]/]/' .claude/settings.json" "no protection got smaller"
  scenario "hook covers one more tool" PASS "" "sed -i 's/\"matcher\":\"Bash\"/\"matcher\":\"Bash|Edit\"/' .claude/settings.json" "no protection got smaller"
  scenario "needs list wrapped" PASS "" "sed -i 's/needs: \[build, pytest\]/needs: [build,\n      pytest]/' .github/workflows/pr-checks.yml" "no protection got smaller"
  scenario "Mergify fallback rule removed" PASS "" "sed -i '/^pull_request_rules/,\$d' .mergify.yml" "no protection got smaller"
  scenario "second owner added" PASS "" "sed -i 's/@me/@me @you/' .github/CODEOWNERS" "no protection got smaller"
  scenario "guard renamed in place" PASS "" "git mv scripts/checks/g.sh scripts/checks/g2.sh" "no protection got smaller"
  scenario "guard renamed and changed" FAIL "" "git mv scripts/checks/g.sh scripts/checks/g2.sh; sed -i '2i exit 0' scripts/checks/g2.sh" "scripts/checks/g.sh"
  scenario "guard renamed to a type the runner skips" FAIL "" "git mv scripts/checks/g.sh scripts/checks/g.py" "scripts/checks/g.sh"
  scenario "hook renamed" FAIL "" "git mv .claude/hooks/a.sh .claude/hooks/b.sh" ".claude/hooks/a.sh"
  scenario "guards job switched off" FAIL "" "sed -i 's/^  repo-guards:/&\n    if: false/' .github/workflows/pr-checks.yml" "repo-guards is switched on"
  scenario "gate step may fail, as an expression" FAIL "" "sed -i 's/^      - run: x/&\n        continue-on-error: \${{ true }}/' .github/workflows/e2e.yml" "continue-on-error"
  scenario "ruff rules widened to the family" PASS "" "sed -i 's/\"PLR0911\", \"PLR0913\"/\"PLR\"/' backend/pyproject.toml" "no protection got smaller"
  # What Fable found on 24/12: a rule could be deleted, and a promise passed as a yes.
  local rule="sed -i '/Ask first/d' .claude/rules/w.md"
  scenario "a promise to ask is not a yes" FAIL "Guardrail change: a dead entry, will ask Sapir 26/12" "$cut" "only ever Sapir"
  scenario "a link to any page is not a yes" FAIL "Guardrail change: a dead entry — Sapir https://example.com/a" "$cut" "only ever Sapir"
  scenario "a link that holds the message" PASS "Guardrail change: a dead entry — Sapir 24/12 20:46, https://claude.ai/code/project/x?thread=cmsg_012An1cYf6zVpChkmTfa5HWa" "$cut" "declares it"
  scenario "a rule deleted" FAIL "" "$rule" "4 words of rules fewer, such as: Ask first then delete"
  scenario "a rule deleted, a reason and no yes" FAIL "Guardrail change: nobody follows this rule" "$rule" "only ever Sapir"
  scenario "a rules file deleted" FAIL "" "git rm -q .claude/rules/w.md" ".claude/rules/w.md"
  scenario "a rule moved to another document" PASS "" "$rule; echo '- Ask first, then delete.' >docs/more.md" "no protection got smaller"
  scenario "a rule moved to the archive" FAIL "" "$rule; echo '- Ask first, then delete.' >docs/rules-history/old.md" "4 words of rules fewer"
  scenario "a rule deleted behind one that moved in" FAIL "" "sed -i '/Never push/d; /Ask first/d' .claude/rules/w.md; sed -i 's/^- Keep the.*/- Never push to main without a word./' .claude/rules/o.md" ".claude/rules/o.md"
  scenario "a rule moved, one word changed" PASS "" "$rule; echo '- Ask her first, then delete.' >>.claude/rules/o.md" "no protection got smaller"
  scenario "a rules file renamed, one word changed" PASS "" "git mv .claude/rules/w.md .claude/rules/v.md; sed -i 's/without a word/without her word/' .claude/rules/v.md" "no protection got smaller"
  scenario "a yes in Hebrew, with the hour" PASS "Guardrail change: a dead entry — ספיר, 24/12 בשעה 20:46, cmsg_012An1cYf6zVpChkmTfa5HWa" "$cut" "declares it"
  scenario "a made-up id is not a yes" FAIL "Guardrail change: a dead entry — Sapir cmsg_xxxxxxxx" "$cut" "only ever Sapir"
  scenario "a rules file renamed" PASS "" "git mv .claude/rules/w.md .claude/rules/v.md" "no protection got smaller"
  scenario "a rule added and one reworded" PASS "" "sed -i 's/Ask first, then delete/Ask first, wait for the yes, then delete/' .claude/rules/w.md" "no protection got smaller"
  scenario "a name fixed in a rule" PASS "" "sed -i 's/push to main without/push main without/' .claude/rules/w.md" "no protection got smaller"
  scenario "a rule retired from the inventory" FAIL "" "echo 'H Another heading' >>docs/rules-history/RETIRED.txt" "rule retired: H Another heading"
  scenario "a banned phrase dropped" FAIL "" "sed -i '/binding/d' scripts/checks/outreach-banned-phrases.txt" "no longer banned"
  scenario "a banned phrase added" PASS "" "printf 'new\tphrase\n' >>scripts/checks/outreach-banned-phrases.txt" "no protection got smaller"
  scenario "the line cap of the rules raised" FAIL "" "sed -i 's/=200/=900/' scripts/checks/always-loaded-rules-cap-guard.sh" "200 -> 900"
  # The real files must still be readable, or every case above is about a sample.
  ran=$((ran + 1))
  python3 "$LIB" --count-real || { bad=$((bad + 1)); echo "  self-test FAIL: a real file holds nothing the reader understands"; }
  rm -rf -- "$tmp"
  if [ "$bad" -ne 0 ]; then echo "guardrail-shrink-guard: $bad of $ran self-test case(s) failed."; return 1; fi
  echo "guardrail-shrink-guard self-test PASS — $ran case(s)."
}

self_test || exit 1
[ "${1:-}" = "--self-test" ] && exit 0

if is_merge_queue_batch; then
  echo "guardrail-shrink-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"; exit 0
fi
if [ "${GITHUB_HEAD_REF:-}" = "staging" ] && [ "${GITHUB_BASE_REF:-}" = "main" ]; then
  echo "guardrail-shrink-guard: skipped — release PR; every change in it passed on its way to staging"; exit 0
fi
check
