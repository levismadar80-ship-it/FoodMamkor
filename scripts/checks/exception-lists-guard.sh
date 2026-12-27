#!/usr/bin/env bash
#
# Module:   exception-lists-guard.sh
# Purpose:  Fail when an exception list (a baseline, an allowlist) is not
#           registered in exception-lists.tsv, or when the guard that reads it
#           passes a line that allows something nobody does any more.
# Touches:  nothing in the checkout; the probe writes to a temp copy.
# Does NOT: hold the rules of any list. Implementation and self-test:
#           scripts/checks/lib/exception_lists.py.
# Related:  scripts/checks/exception-lists.tsv (the register).
# History:  MEH-4467 (creation, 26/12/2026).
#
# A probe adds a line that matches nothing and requires a red. A PR probes only
# the guards it changed; the weekly run (GITHUB_EVENT_NAME=schedule) probes all.
#
# USAGE
#   bash scripts/checks/exception-lists-guard.sh            # check
#   bash scripts/checks/exception-lists-guard.sh --probe    # probe every guard
#   bash scripts/checks/exception-lists-guard.sh --prune    # drop the stale lines
#   bash scripts/checks/exception-lists-guard.sh --self-test
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
PY=scripts/checks/lib/exception_lists.py
[ "$#" -eq 0 ] || exec python3 "$PY" "$@"

python3 "$PY" --self-test >/dev/null || {
  python3 "$PY" --self-test
  echo "$PY:1: self-test failed, so every result of this guard is void"
  exit 1
}
[ "${GITHUB_EVENT_NAME:-}" != "schedule" ] || exec python3 "$PY" --probe
# shellcheck source=lib/merge-queue-batch.sh
. scripts/checks/lib/merge-queue-batch.sh
# shellcheck source=lib/pr-base.sh
. scripts/checks/lib/pr-base.sh
changed=()
if base="$(pr_base any-name)"; then
  [ "$base" != "unresolved" ] || { echo "exception-lists-guard: this PR's base commit is not in the checkout"; exit 1; }
  mapfile -t changed < <(git -c core.quotePath=false diff --name-only "$base" -- scripts/checks; git ls-files --others --exclude-standard scripts/checks)
fi
exec python3 "$PY" ${changed[@]+"${changed[@]}"}
