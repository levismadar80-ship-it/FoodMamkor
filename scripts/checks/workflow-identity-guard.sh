#!/usr/bin/env bash
#
# Purpose:  Fail when a workflow trusts a name that anyone can choose: an issue
#           title with no check of who opened it, or a branch name as the
#           concurrency group (MEH-4900).
#
# THE RULE, in .github/workflows/*.yml, comments skipped
#   - a lookup by `i.title === ` also checks `i.user.login` on the same line,
#     or lists by a label (an outsider cannot set one);
#   - a `group:` line is keyed by the PR number, not `github.head_ref`
#     (`startsWith(github.head_ref, ...)` only reads the prefix, and is fine).
#   KNOWN LIMITS: one line at a time; a lookup split over lines is not seen.
#
# ESCAPE HATCH: `guard-ok: <reason>` in a comment on the line above.
#
# USAGE
#   bash scripts/checks/workflow-identity-guard.sh [dir]
#   bash scripts/checks/workflow-identity-guard.sh --self-test
#
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

scan() {
  local file
  for file in "$1"/*.yml; do
    awk '
      /^[[:space:]]*(#|\/\/)/ { ok = /guard-ok: *[^ ]/; next }
      {
        rest = $0
        gsub(/startsWith\(github\.head_ref,/, "", rest)
        bad = (/i\.title === / && !/i\.user\.login === /) ||
              (/^[[:space:]]*group:/ && rest ~ /github\.head_ref/)
        if (bad && !ok) print "  FAIL " FILENAME ":" FNR
        ok = 0
      }' "$file"
  done
}

if [ "${1:-}" = "--self-test" ]; then
  tmp="$(mktemp -d)"
  cat > "$tmp/probe.yml" <<'FIXTURE'
  group: x-${{ github.head_ref || github.ref }}
  group: x-${{ github.event.pull_request.number || github.ref }}
  # group: x-${{ github.head_ref }}
  group: x-${{ startsWith(github.head_ref, 'mergify/') && github.sha || 'code' }}
  if (open.some((i) => i.title === title)) return;
  open.find((i) => i.title === title && i.user.login === 'github-actions[bot]');
  // guard-ok: the list is read by label
  open.find((i) => i.title === title);
  // guard-ok:
  open.find((i) => i.title === title);
FIXTURE
  # A real file that does both the right way (MEH-1909).
  cp .github/workflows/recurring-checks.yml "$tmp/real.yml"
  got="$(scan "$tmp" | sed 's/.*\///' | paste -sd' ')"
  expected="probe.yml:1 probe.yml:5 probe.yml:10"
  [ "$got" = "$expected" ] && { echo "workflow-identity-guard self-test PASS: $got"; exit 0; }
  echo "workflow-identity-guard self-test FAIL: expected [$expected], got [$got]"
  exit 1
fi

out="$(scan "${1:-.github/workflows}")"
if [ -n "$out" ]; then
  echo "$out"
  echo "workflow-identity-guard: check who opened the issue, and key a group by the PR number."
  exit 1
fi
echo "workflow-identity-guard: OK"
