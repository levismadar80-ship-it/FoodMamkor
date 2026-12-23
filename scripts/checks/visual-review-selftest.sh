#!/usr/bin/env bash
#
# Module:   visual-review-selftest.sh
# Purpose:  Run the self-test of scripts/ci/visual-review.py, which decides
#           whether the required `Visual review` status passes. Nothing ran it
#           in CI before 22/12 (MEH-3816).
#           Since 23/12 also the tests of the capture script it reads from
#           (scripts/ci/pr-screenshots.mjs): nothing ran them, and they had been
#           failing since the capture learned to scroll.
# Does NOT: call a model or the network.
# Related:  scripts/ci/visual-review.py, .github/workflows/pr-screenshots.yml
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 -I scripts/ci/visual-review.py --self-test
if ! out="$(node --test --test-reporter=tap scripts/ci/__tests__/pr-screenshots.test.mjs 2>&1)"; then
  printf '%s\n' "$out" | grep -E '^not ok|error:|^# (pass|fail)' >&2
  echo "scripts/ci/__tests__/pr-screenshots.test.mjs:1: capture tests failed" >&2
  exit 1
fi
echo "pr-screenshots: $(printf '%s\n' "$out" | sed -n 's/^# pass //p') tests pass"
