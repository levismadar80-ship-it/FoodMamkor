#!/usr/bin/env bash
#
# Purpose:  Run the unit tests of scripts/ci/e2e-select-specs.mjs, which picks
#           the E2E specs a PR runs, so a wrong pick cannot pass in silence
#           (MEH-4467).
#
# e2e-select-specs-selftest.sh — BLOCKING (MEH-4467).
#
# Runs the unit tests of scripts/ci/e2e-select-specs.mjs, the script that picks
# which E2E specs a PR runs (Sapir 15/12/2026, «smart tests only»). A wrong
# pick is silent: the PR goes green on specs that never saw its change. So the
# rules that send a change to the full suite (backend, root layout, configs,
# no route map, half the specs or more, an odd spec name) are held here, on
# every PR, by the repo guards job.
#
# Shown failing (15/12): FULL_SHARE 0.5 -> 2 reds «over half the specs
# selected runs the full suite»; dropping the backend rule reds «the root
# layout, backend and config run the full suite».
#
# Does NOT: check that a recorded route map is fresh, or that the workflow
# reads the selector's output (docs/ci/e2e-smart-select.patch.md).

set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root" || exit 1
if ! command -v node >/dev/null 2>&1; then
  echo "e2e-select-specs-selftest: node not found — cannot run, failing loud" >&2
  exit 1
fi
out="$(node --test --test-reporter=tap scripts/ci/__tests__/e2e-select-specs.test.mjs 2>&1)"
rc=$?
pass="$(printf '%s\n' "$out" | sed -n 's/^# pass //p')"
if [ "$rc" -ne 0 ] || [ -z "$pass" ] || [ "$pass" -eq 0 ]; then
  printf '%s\n' "$out" | grep -E '^not ok|^# (pass|fail)' >&2
  echo "scripts/ci/__tests__/e2e-select-specs.test.mjs:1: selector tests failed (rc=$rc, pass=${pass:-none})" >&2
  exit 1
fi
echo "e2e-select-specs-selftest: $pass tests pass"
