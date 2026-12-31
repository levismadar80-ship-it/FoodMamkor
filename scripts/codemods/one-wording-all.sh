#!/usr/bin/env bash
#
# Module:   one-wording-all
# Purpose:  One command for a branch cut after the plain-quotes change is on
#           staging: email wording to *_copy.py, one opening and ending in the
#           emails, one wording per action on the site, then the generated files.
# Does NOT: commit. Needs frontend/node_modules and backend/.venv.
# Related:  email_copy_files.py, email_tone.py, uniform_words.py.
# History:  MEH-4467 (creation)
#
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export PATH="$PWD/backend/.venv/bin:$PATH"
fmt() { (cd backend && git -C .. diff --name-only --diff-filter=d -z -- '*.py' | sed -z 's|^|../|' | xargs -0r ruff format -q); (cd backend && git -C .. ls-files -o --exclude-standard -z -- '*_copy.py' | sed -z 's|^|../|' | xargs -0r ruff format -q); }
if [ "${1:-}" != "--words-only" ]; then
  python3 scripts/codemods/email_copy_files.py --write
  fmt
fi
python3 scripts/codemods/email_tone.py
# owner-word reads a list of files: a moved text is read in its new one. The two
# excused texts below moved too, with their excuse.
python3 - <<'PY'
import json
from pathlib import Path

path = Path("scripts/checks/owner-word.json")
data = json.loads(path.read_text(encoding="utf-8"))
names = {f: f.replace("auth_emails.py", "auth_hebrew_only.py")[:-3] + "_copy.py" for f in data["python_files"]}
new = [c for c in names.values() if Path(c).exists()]
data["python_files"] = sorted({*data["python_files"], *new})
moved = {
    "content_notifications.py: , הזמנה לשתף את הפוסט (Collab)": "content_notifications_copy.py: שלחנו לחשבון האינסטגרם שלכם, @",
    "draft_merge_emails.py: ייתכן שיש כבר עמוד ל": "draft_merge_emails_copy.py: ייתכן שיש כבר עמוד ל{safe_new}",
}
data["exceptions"] = {
    k.replace(k.rpartition("/")[2], moved.get(k.rpartition("/")[2], k.rpartition("/")[2])): why
    for k, why in data["exceptions"].items()
}
path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
PY
python3 scripts/codemods/uniform_words.py --write > /dev/null
fmt
python scripts/shared_constants.py
(cd frontend && WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js __tests__/ChatKnowledgeSync.test.js)
PYTHONPATH=.:backend UPDATE_BILLING_LETTERS=1 python -m pytest --noconftest -q -p no:cacheprovider tests/test_meh4467_charged_letters.py
bash scripts/checks/email-copy-inline-guard.sh --update-baseline
bash scripts/checks/messages-hygiene-guard.sh --update-baseline
bash scripts/checks/openapi-codegen-drift-guard.sh --write
node scripts/page-dates.mjs --write
python scripts/ci/ci_catalog.py
bash scripts/checks/one-wording-guard.sh
git status --short
