#!/usr/bin/env bash
#
# Module:   repeated-look-guard.sh
# Purpose:  Fail when a pull request writes by hand a box (same border, corners,
#           ground and padding) that is then in another file too.
#           That look needs one shared part, not one more copy. No list of
#           known parts is involved, so it also finds looks nobody named yet.
# Touches:  reads the PR diff and the screens, writes stdout.
# Does NOT: report text styles, looks built outside className, or two
#           looks that differ by one class. Known parts are blocked by the
#           `design-system/*` lint rules.
# Related:  scripts/qa/repeated-looks.mjs (the scan), its cases in
#           frontend/__tests__/RepeatedLooks.test.js, reuse-line-guard.sh.
# History:  MEH-4467 (creation; Sapir 25/12: at every change, not a monthly report); MEH-4821
#           (blocks, and from the second copy, Sapir 01/01/2027: «אז תחסום איפה שצריך»).
#
# A box that is meant to stand alone: `look-ok: <reason>` in a comment of the file.

set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1
. scripts/checks/lib/merge-queue-batch.sh

if is_merge_queue_batch; then
  echo "repeated-look-guard: skipped, each PR of a Mergify batch was read on its own"
  exit 0
fi
case "${GITHUB_HEAD_REF:-}" in
  dependabot/*|staging) echo "repeated-look-guard: skipped, release or dependabot PR"; exit 0 ;;
esac
if [ -z "${GITHUB_BASE_REF:-}" ]; then
  echo "repeated-look-guard: not a pull request, nothing to check."
  exit 0
fi

base="origin/$GITHUB_BASE_REF"
git merge-base "$base" HEAD >/dev/null 2>&1 || git fetch --no-tags --quiet --depth=100 origin "$GITHUB_BASE_REF" 2>/dev/null || true
if ! from="$(git merge-base "$base" HEAD 2>/dev/null)" && ! from="$(git rev-parse --verify --quiet 'HEAD^1')"; then
  echo "::warning::WARNING repeated-look-guard: no commit to compare with, nothing was checked."
  exit 0
fi
errors="$(mktemp)"
if ! found="$(node scripts/qa/repeated-looks.mjs --min-files 2 --against "$from" 2>"$errors")"; then
  echo "::error::repeated-look-guard: the scan failed, nothing was checked. $(grep -m1 Error "$errors")"
  exit 1
fi
if [ -z "$found" ]; then
  echo "repeated-look-guard: OK, no box was written by hand once more."
  exit 0
fi
while IFS= read -r line; do
  echo "::error::repeated-look-guard: $line. Use the shared part (frontend/components/CLAUDE.md) or make one and move the others to it; a box meant to differ takes a comment look-ok: <reason> (MEH-4821)."
done <<< "$found"
exit 1
