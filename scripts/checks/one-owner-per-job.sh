#!/usr/bin/env bash
#
# Module:   one-owner-per-job.sh
# Purpose:  Fail when a second file starts doing a UI job one file already
#           owns (site search, city picker, geolocation, map markers, …),
#           even when the copy is written in other words (MEH-4467, Sapir
#           15/12: two home search components shipped and no check caught it).
# Touches:  nothing — reads frontend/{app,components,lib}.
# Does NOT: compare text (clone-ratchet.sh) or names (duplicate-name-guard.sh).
# Related:  scripts/checks/lib/one_owner_per_job.mjs (scanner + self-test),
#           scripts/checks/one-owner-per-job.json (jobs, owners, frozen copies),
#           docs/audits/2026-12-duplicate-components.md (findings, fold plan).
# History:  MEH-4467 (creation).
#
# CONTROL: the self-test runs first; it must find a copy written with an alias
# and must scan the real tree (over 100 files), or every result is void.
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
node scripts/checks/lib/one_owner_per_job.mjs --self-test || { echo "one-owner-per-job: self-test failed — every result below is void."; exit 1; }
[ "${1:-}" = "--self-test" ] && exit 0
exec node scripts/checks/lib/one_owner_per_job.mjs "$@"
