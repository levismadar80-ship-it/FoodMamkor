#!/usr/bin/env bash
#
# Module:   visual-review-selftest.sh
# Purpose:  Run the self-test of scripts/ci/visual-review.py, which decides
#           whether the required `Visual review` status passes. Nothing ran it
#           in CI before 22/12 (MEH-3816).
# Does NOT: call a model or the network.
# Related:  scripts/ci/visual-review.py, .github/workflows/pr-screenshots.yml
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 -I scripts/ci/visual-review.py --self-test
