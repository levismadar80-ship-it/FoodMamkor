#!/usr/bin/env bash
#
# Module:   plain-quotes-all
# Purpose:  One command for a branch after it merges staging: angle quotes to
#           plain ", then every generated file that carries those texts.
# Does NOT: commit, or touch a branch whose tree is not installed: needs
#           frontend/node_modules and backend/.venv.
# Related:  scripts/codemods/plain_quotes.py; docs/COPY_STYLE.md §8.
# History:  MEH-4467 (creation).
#
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export PATH="$PWD/backend/.venv/bin:$PATH"
python3 scripts/codemods/plain_quotes.py
python scripts/shared_constants.py
(cd frontend && WRITE_CHAT_KNOWLEDGE=1 npx vitest run __tests__/ChatFaqSync.test.js __tests__/ChatKnowledgeSync.test.js)
(cd frontend && WRITE_UI_NAMES=1 npx vitest run __tests__/UiNames.test.jsx >/dev/null || true; npx vitest run __tests__/UiNames.test.jsx)
UPDATE_MCP_FINGERPRINTS=1 python -m pytest -q -p no:cacheprovider tests/test_meh2109_mcp_contract.py -k fingerprint
bash scripts/checks/openapi-codegen-drift-guard.sh --write
node scripts/page-dates.mjs --write
bash scripts/checks/messages-hygiene-guard.sh --update-baseline
python scripts/ci/ci_catalog.py
bash scripts/checks/plain-quotes-guard.sh
git status --short
