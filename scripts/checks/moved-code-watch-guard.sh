#!/usr/bin/env bash
#
# Module:   moved-code-watch-guard.sh
# Purpose:  Fail when a PR moves code out of a file that a check names, into a
#           file the check does not name. Such a check stays green and covers
#           nothing.
# Touches:  nothing. Reads git objects, scripts/checks and .claude/rules.
# Does NOT: follow code rewritten on the way, or tests that read a file by name
#           (they look for its text, so they fail on their own).
# Related:  scripts/checks/lib/moved_code_watch.py (the scanner, self-test),
#           scripts/checks/moved-code-watch-ok.txt (exceptions, with a reason).
# History:  MEH-4467 (creation, Sapir 01/01/2027: a refactor left several checks
#           reading the old files).
#
# CONTROL: the self-test runs first; it must catch a fake move and stay quiet
# once the check names the new file.
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
SCAN=scripts/checks/lib/moved_code_watch.py
python3 "$SCAN" --self-test || { echo "moved-code-watch: self-test failed, so every result below is void."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0

# shellcheck source=scripts/checks/lib/merge-queue-batch.sh
source scripts/checks/lib/merge-queue-batch.sh
# shellcheck source=scripts/checks/lib/pr-base.sh
source scripts/checks/lib/pr-base.sh
if ! base="$(pr_base)"; then
  echo "moved-code-watch: not one PR into staging (a batch, a train, a release, a push); each PR was checked on its own."; exit 0
fi
[ "$base" = "unresolved" ] && { echo "moved-code-watch: FAIL. No base commit to compare with."; exit 1; }
exec python3 "$SCAN" "$base"
