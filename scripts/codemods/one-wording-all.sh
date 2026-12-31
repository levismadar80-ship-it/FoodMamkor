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
# These two texts moved to a copy file, where the guard has nothing to excuse.
sed -i '/content_notifications.py: , הזמנה לשתף את הפוסט/d;/draft_merge_emails.py: ייתכן שיש כבר עמוד ל/d' scripts/checks/owner-word.json
python3 scripts/codemods/uniform_words.py --write > /dev/null
fmt
python scripts/shared_constants.py
(cd frontend && WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js __tests__/ChatKnowledgeSync.test.js)
bash scripts/checks/email-copy-inline-guard.sh --update-baseline
bash scripts/checks/messages-hygiene-guard.sh --update-baseline
bash scripts/checks/openapi-codegen-drift-guard.sh --write
node scripts/page-dates.mjs --write
python scripts/ci/ci_catalog.py
python3 scripts/codemods/uniform_words.py --check
git status --short
