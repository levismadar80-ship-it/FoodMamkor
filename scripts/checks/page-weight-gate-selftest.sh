#!/usr/bin/env bash
# Module:   page-weight-gate-selftest.sh
# Purpose:  Runs the self-test of scripts/checks/page-weight-gate.mjs in Repo
#           guards, so a change that breaks the gate's comparison goes red on
#           the PR that makes it (MEH-4088).
# Does NOT: measure any page; the gate itself runs in e2e.yml after Lighthouse.
set -euo pipefail
cd "$(dirname "$0")/../.."
node --test scripts/checks/page-weight-gate.test.mjs
