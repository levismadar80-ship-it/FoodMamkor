#!/usr/bin/env bash
#
# Purpose:  Run the unit tests of scripts/ci/select-unit-tests.mjs, which picks
#           the vitest and pytest files a PR runs, so a wrong pick cannot pass
#           in silence (MEH-4467).
#
# select-unit-tests-selftest.sh — BLOCKING (MEH-4467).
#
# A wrong pick is silent: the PR goes green on tests that never saw its change
# and the queue batch pays for it. So the rules that send a change to the whole
# suite (backend code, manifests, shared test files, the workflow itself, a
# broken selector) and the workflow step that never narrows a batch or a
# release PR are held here, on every PR, by the repo guards job.
#
# Shown failing (25/12): removing the mergify/merge-queue test from the step
# reds «the batch, a release PR … never narrow»; dropping the source-scanner
# rule reds «a source file picks …».
#
# Does NOT: prove that the pick is complete. The batch runs every test before
# anything lands.

set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "select-unit-tests-selftest: node not found — cannot run, failing loud" >&2
  exit 1
fi
out="$(node --test --test-reporter=tap scripts/ci/__tests__/select-unit-tests.test.mjs 2>&1)"
rc=$?
pass="$(printf '%s\n' "$out" | sed -n 's/^# pass //p')"
if [ "$rc" -ne 0 ] || [ -z "$pass" ] || [ "$pass" -eq 0 ]; then
  printf '%s\n' "$out" | grep -E '^not ok|^# (pass|fail)' >&2
  echo "scripts/ci/__tests__/select-unit-tests.test.mjs:1: selector tests failed (rc=$rc, pass=${pass:-none})" >&2
  exit 1
fi
echo "select-unit-tests-selftest: $pass tests pass"
