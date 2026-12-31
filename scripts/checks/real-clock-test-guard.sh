#!/usr/bin/env bash
#
# Module:   real-clock-test-guard.sh
# Purpose:  A NEW unit-test file that reads the real clock (datetime.now,
#           utcnow, utc_now(), date.today, time.time; Date.now, new Date())
#           must also freeze it (freezegun / time_machine / monkeypatch of the
#           clock; vi.useFakeTimers / setSystemTime / a Date spy), or carry
#           `guard-ok: <reason>` next to the read. Files that already do it are
#           listed in real-clock-test-baseline.txt and may stay; the list may
#           only shrink. A half that finds no test files at all fails.
# Touches:  nothing — reads tests/ and frontend/__tests__.
# Does NOT: parse code, or look at E2E specs (their seed runs on the server's
#           clock; see 57-order-journey's evening fix, #6890). A frozen test
#           can still be wrong; this only stops the time-of-day class of red.
# Related:  scripts/checks/lib/real_clock_tests.py (the scanner and its limits),
#           scripts/checks/README.md (contract), real-clock-test-baseline.txt.
# History:  MEH-4440, 19/12/2026 (Topaz, «תתקן את הכל»): tests that passed in
#           the morning failed after 19:00 Israel (6728's unit test, the
#           57-order-journey seed) and pushed PRs out of the merge queue.
#           Freezing time in tests is the standard fix (freezegun, Vitest
#           fake timers); this guard keeps new tests from adding to the debt.
#           MEH-4467, 31/12/2026: until then it looked for the server tests in
#           backend/tests, which never existed, and so had checked none of them.
# Usage:    scripts/checks/real-clock-test-guard.sh [--update-baseline|--self-test]
set -uo pipefail
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
SCAN=scripts/checks/lib/real_clock_tests.py
python3 "$SCAN" --self-test || { echo "real-clock-test-guard: FAIL — self-test"; exit 1; }
[ "${1:-}" = "--self-test" ] && { echo "real-clock-test-guard: self-test OK"; exit 0; }
python3 "$SCAN" "$@"
