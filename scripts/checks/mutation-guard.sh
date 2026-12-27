#!/usr/bin/env bash
#
# Module:   mutation-guard.sh
# Purpose:  A PR that changes a money-or-permissions file (the [tool.mutmut]
#           only_mutate list in backend/pyproject.toml) must show a mutation
#           run in its body: a «## Mutation» section with the lines that
#           scripts/mutation/run.sh printed, or «Mutation: n/a — <reason>».
# Touches:  nothing — reads the PR event and git diff.
# Does NOT: run mutmut (two hours on 4 cores — too slow for a PR job; the
#           PR's thread runs it, and recurring-checks.yml (job mutation) re-runs
#           the whole set monthly and opens a GitHub issue on a new survivor).
# Related:  scripts/mutation/run.sh, scripts/checks/big-sites-guard.sh (same
#           PR-body pattern), .claude/rules/testing.md «Tests that pass for
#           the wrong reason».
# History:  MEH-3295 (creation). WARN-ONLY: a PR body edited after the run
#           does not re-run this job, so blocking would strand a fixed PR.
set -uo pipefail

source "$(dirname "${BASH_SOURCE[0]}")/lib/exact-pr-diff.sh"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

# MEH-3176 follow-up (18/11): warn until BLOCK_FROM, block from that date — the
# 15–18/11 audit found this line missing on most PRs while it only warned.
BLOCK_FROM="2026-11-22"
. "$(dirname "${BASH_SOURCE[0]}")/lib/merge-queue-batch.sh"
# A Mergify batch PR: every member PR passed this guard at queue time (MEH-4440).
if is_merge_queue_batch; then
  echo "mutation-guard: skipped — Mergify batch PR; each queued PR passed it on its own (MEH-4440)"
  exit 0
fi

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
critical_files() {
  # The paths in [tool.mutmut] only_mutate, prefixed backend/.
  python3 -I - <<'PY'
import tomllib
with open("backend/pyproject.toml", "rb") as f:
    paths = tomllib.load(f)["tool"]["mutmut"]["only_mutate"]
for p in paths:
    print("backend/" + p)
PY
}

pr_body() {
  if [ -n "${MUTATION_PR_BODY+x}" ]; then printf '%s\n' "$MUTATION_PR_BODY"; return 0; fi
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
  if [ -n "${MUTATION_CHANGED+x}" ]; then printf '%s\n' "$MUTATION_CHANGED"; return 0; fi
  [ -n "${GITHUB_BASE_REF:-}" ] || return 1
  exact_pr_diff --name-only && return 0
  git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
  git merge-base "origin/$GITHUB_BASE_REF" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --deepen=100 2>/dev/null || true
  git diff --name-only "origin/$GITHUB_BASE_REF...HEAD" 2>/dev/null || return 2
}

if ! crit="$(critical_files)" || [ -z "$crit" ]; then
  echo "mutation-guard: WARNING — could not read [tool.mutmut] only_mutate from backend/pyproject.toml; nothing was checked"
  exit 0
fi
if ! body="$(pr_body)"; then
  echo "mutation-guard: skipped — not a pull request (no PR body to read)"
  exit 0
fi
files="$(changed_files)"; rc=$?
if [ "$rc" -eq 1 ]; then
  echo "mutation-guard: skipped — no base branch to diff against"
  exit 0
elif [ "$rc" -ne 0 ]; then
  echo "mutation-guard: WARNING — could not diff against origin/$GITHUB_BASE_REF; nothing was checked"
  exit 0
fi
hit=""
while IFS= read -r f; do
  [ -n "$f" ] && grep -qxF "$f" <<<"$crit" && { hit="$f"; break; }
done <<<"$files"
if [ -z "$hit" ]; then
  echo "mutation-guard: OK — no money-or-permissions file changed"
elif grep -qiE '^Mutation:[[:space:]]*n/a' <<<"$body"; then
  echo "mutation-guard: OK — PR body says Mutation: n/a"
elif grep -qiE '^##[[:space:]]+Mutation[[:space:]]*$' <<<"$body" \
  && grep -qE '^[[:space:]]*TOTAL[[:space:]]*\|' <<<"$body" \
  && ! grep -qE 'MUTATION (VOID|INCOMPLETE|RUN FAILED)' <<<"$body"; then
  echo "mutation-guard: OK — PR body has the Mutation table"
elif grep -qiE '^##[[:space:]]+Mutation[[:space:]]*$' <<<"$body" && ! release_or_bot; then
  # MEH-4448: «## Mutation — not measured locally» passed this guard while
  # every local run was void (#6010, #6027). The section must carry the table
  # run.sh printed (its «TOTAL |» line), never a VOID/INCOMPLETE verdict.
  echo "mutation-guard: FAIL — $hit is in the mutation set, and the «## Mutation» section has no report table («TOTAL |» line from bash scripts/mutation/run.sh --changed), or quotes a VOID / INCOMPLETE run. Fix the run; a section that says it was not measured is not evidence (MEH-4448)"
  exit 1
elif release_or_bot; then
  echo "mutation-guard: skipped — release or dependabot PR"
elif blocking_now; then
  echo "mutation-guard: FAIL (blocking since $BLOCK_FROM) — $hit is in the mutation set, and the PR body has no «## Mutation» section or «Mutation: n/a — <reason>» line (testing.md, MEH-3295)"
  exit 1
else
  echo "mutation-guard: WARNING — $hit is in the mutation set, and the PR body has no «## Mutation» section (paste what bash scripts/mutation/run.sh --changed printed) or «Mutation: n/a — <reason>» line (testing.md, MEH-3295)"
fi
exit 0
