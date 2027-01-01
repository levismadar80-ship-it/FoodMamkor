#!/usr/bin/env bash
#
# Purpose:  Run the self-test of scripts/ci/staging_health.py, which decides
#           the required Staging health status, and check that Mergify uses
#           the same fix label (MEH-4440).
#
# staging-health-selftest.sh — BLOCKING (MEH-4440).
#
# Runs the self-test of scripts/ci/staging_health.py, the script behind the
# required `Staging health` status (rule 41). Until 22/12 that self-test ran
# only by hand. It also holds that `.mergify.yml` gives queue priority to the
# same label the script passes on a red staging: with two label names, #7116
# (21/12) had one and not the other.
#
# Shown failing (22/12): `all(` -> `any(` in effective_labels reds «batch
# mixing a fix with an ordinary PR»; label=staging-fix in .mergify.yml reds the
# label check.
#
# Does NOT: call GitHub, or check that Mergify still writes the metadata block
# into its draft PRs (due to go on 2027-06-30; see batch_members).

set -uo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root" || exit 1
py="$(command -v python3 || command -v python)" || {
  echo "staging-health-selftest: python not found — cannot run, failing loud" >&2; exit 1; }
out="$("$py" scripts/ci/staging_health.py --self-test 2>&1)"
rc=$?
pass="$(printf '%s\n' "$out" | grep -c '^  \[ok\]')"
if [ "$rc" -ne 0 ] || [ "$pass" -eq 0 ]; then
  printf '%s\n' "$out" | grep -v '^  \[ok\]' >&2
  echo "scripts/ci/staging_health.py:1: self-test failed (rc=$rc, pass=$pass)" >&2
  exit 1
fi
label="$(sed -n 's/^FIX_LABEL = "\(.*\)"$/\1/p' scripts/ci/staging_health.py)"
if [ -z "$label" ] || ! grep -qE "^ *- label=${label}\$" < <(sed -n '/^priority_rules:/,$p' .mergify.yml); then
  echo ".mergify.yml:1: priority_rules does not use the label «${label:-?}» that staging_health.py passes on a red staging" >&2
  exit 1
fi
echo "staging-health-selftest: $pass checks pass, one fix label (${label})"
