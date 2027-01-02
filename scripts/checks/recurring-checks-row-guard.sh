#!/usr/bin/env bash
# Module:   recurring-checks-row-guard.sh
# Purpose:  FAIL when a workflow runs on a schedule and has no row in
#           docs/ops/recurring-checks.md (workflow rule 49: «a check that is
#           not in the list does not exist»). Until now only the weekly scan
#           saw it, days after the workflow had merged. Also fails a state
#           typed by hand: the last run on GitHub says it (MEH-4821).
# Touches:  nothing. Reads .github/workflows/*.yml and the register.
# Does NOT: check that the row is right, or see checks that run outside GitHub
#           (Cloudflare Workers, Sentry monitors, Claude scheduled tasks).
# Related:  scripts/ops/recurring_checks_drift.py (the reader; the weekly
#           recurring-checks.yml runs it too),
#           scripts/ops/recurring_checks_status.py (typed_states, the last runs).
# History:  MEH-4467 (creation); MEH-4821 (typed states).
set -uo pipefail
cd "$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)" || exit 1

python3 - <<'PY' || exit 1
import pathlib
import sys
import tempfile

sys.path.insert(0, "scripts/ops")
from recurring_checks_drift import missing
from recurring_checks_status import typed_states

with tempfile.TemporaryDirectory() as d:
    root = pathlib.Path(d)
    (root / "listed.yml").write_text("on:\n  schedule:\n    - cron: '0 1 * * *'\n", encoding="utf-8")
    (root / "unlisted.yml").write_text("on:\n  schedule:\n    - cron: '0 1 * * *'\n", encoding="utf-8")
    (root / "on-push.yml").write_text("on:\n  push:\n", encoding="utf-8")
    (root / "register.md").write_text("| x | `listed.yml` |\n", encoding="utf-8")
    got = missing(root, root / "register.md")
    head = "| a | b | c | d | מצב | e |\n|---|---|---|---|---|---|\n"
    row = "| {} | b | {} | GitHub | {} | e |\n"
    typed = typed_states(head + row.format("good", "`listed.yml`", "לפי הריצה")
                         + row.format("typed", "`listed.yml`", "פעילה")
                         + row.format("dated", "Sentry", "מושהית (23/12)")
                         + row.format("nothing to read", "Sentry", "לפי הריצה"), root)
if got != ["unlisted.yml"]:
    sys.exit(f"self-test FAIL: expected only unlisted.yml, got {got}")
if [t.split(",")[1].split(":")[0].strip() for t in typed] != ["typed", "dated", "nothing to read"]:
    sys.exit(f"self-test FAIL: typed states, got {typed}")
print("recurring-checks-row-guard self-test PASS")
PY
[ "${1:-}" = "--self-test" ] && exit 0

if ! python3 scripts/ops/recurring_checks_drift.py; then
  echo "Add or fix its row in docs/ops/recurring-checks.md in this PR: what it checks, where it runs, where its state is read, where the result goes."
  exit 1
fi
