#!/usr/bin/env bash
# The whole import-direction step on a clean tree. From the repo root. TEST_DATABASE_URL must be set.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
for m in $(python -c "import json;print(*json.load(open('$here/moves.json')))"); do python -W ignore "$here/move_to_services.py" "$m"; done
git status --short -uall | awk '{print $2}' | grep '\.py$' > "$here/moved_files.txt"
xargs ruff check -q --fix --select F401 < "$here/moved_files.txt" || true
xargs ruff format -q < "$here/moved_files.txt"
python "$here/follow_moves.py"
git add backend/app tests docs/features docs/NOTIFICATIONS.md scripts/checks/owner-word.json scripts/checks/backend-error-copy-baseline.txt scripts/shared_constants.py scripts/oneoff/eval_meh2335_moderation.py scripts/release/_action_map_p01.py scripts/release/action_map.py .claude/rules/notifications.md
python "$here/lower_baseline.py"
git add scripts/checks/import-direction-baseline.txt
# A site test keeps the list of server files that call the model.
sed -i 's|"routers/reviews.py": {|"services/review_writes.py": {|' frontend/__tests__/AiNoticeCoverage.test.js; git add frontend/__tests__/AiNoticeCoverage.test.js
