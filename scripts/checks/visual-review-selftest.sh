#!/usr/bin/env bash
#
# Module:   visual-review-selftest.sh
# Purpose:  Run the self-test of scripts/ci/visual-review.py, which decides
#           whether the required `Visual review` status passes. Nothing ran it
#           in CI before 22/12 (MEH-3816). Since 23/12 also the tests of the
#           capture script it reads, which nothing ran either, and since 24/12
#           those of screen-states.mjs, and since 26/12 of gallery-site.mjs
#           (MEH-4467), since 29/12 of release/home_pictures.mjs, and since 31/12
#           of sweep-coverage.mjs.
# Does NOT: call a model or the network.
# Related:  scripts/ci/visual-review.py, .github/workflows/pr-screenshots.yml
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 -I scripts/ci/visual-review.py --self-test
if ! out="$(node --test scripts/ci/__tests__/pr-screenshots.test.mjs scripts/ci/__tests__/screen-states.test.mjs scripts/qa/gallery-site.test.mjs scripts/qa/sweep-coverage.test.mjs scripts/release/home_pictures.test.mjs 2>&1)"; then
  printf '%s\n' "$out" | tail -40
  exit 1
fi
echo "pr-screenshots, screen-states, gallery-site, sweep-coverage and home_pictures tests OK"
