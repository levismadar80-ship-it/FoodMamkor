#!/usr/bin/env bash
# Module:   ai_golden/touched.sh
# Purpose:  Did a push change what the site's assistant knows, looks up or is
#           told? Then its questions run against staging right after the deploy
#           (.github/workflows/post-deploy-checks.yml), not only on Sunday.
# Usage:    scripts/ai_golden/touched.sh <before-sha> <after-sha>
#           scripts/ai_golden/touched.sh --self-test
# Output:   `assistant=true|false`, also to $GITHUB_OUTPUT.
# FAILS SAFE: a before-sha it cannot read answers true.
# History:  MEH-4467 (creation; Sapir 26/12/2026: how to stop the assistant's
#           faults at the root).
set -uo pipefail
cd "$(git rev-parse --show-toplevel)" || exit 1

# One pattern, on names: a new chat_*.py or chat_*.json counts by itself.
WATCHED='^backend/app/(routers/chat(_owner)?\.py|site_pages\.py|services/(chat_|owner_assistant|owner_guides|ai_text|ai_budget|unanswered_topics|producer_faqs|search_service|mcp_(activities|directory|protocol|search_args|listing_args))[^/]*|data/chat_[^/]*)$|^scripts/ai_golden/'

watched() { grep -Eq "$WATCHED"; }

if [ "${1:-}" = "--self-test" ]; then
  fail=0
  for f in backend/app/routers/chat.py backend/app/routers/chat_owner.py backend/app/services/owner_assistant_turn.py backend/app/services/owner_guides.py backend/app/services/chat_new.py backend/app/data/chat_faq.json scripts/ai_golden/cases.json; do
    echo "$f" | watched || { echo "missed: $f"; fail=1; }
  done
  for f in backend/app/routers/orders.py docs/features/chat.md frontend/messages/he.json; do
    echo "$f" | watched && { echo "caught by mistake: $f"; fail=1; }
  done
  # Every name in the pattern is a real file, so a rename cannot switch it off.
  for f in routers/chat.py routers/chat_owner.py services/owner_assistant.py services/owner_guides.py site_pages.py services/ai_text.py services/ai_budget.py services/unanswered_topics.py services/producer_faqs.py services/search_service.py services/mcp_activities.py services/mcp_directory.py services/mcp_protocol.py services/mcp_search_args.py services/mcp_listing_args.py; do
    [ -f "backend/app/$f" ] || { echo "gone: backend/app/$f"; fail=1; }
  done
  [ "$fail" = 0 ] && echo "self-test OK"
  exit "$fail"
fi

answer=true
if [ -n "${1:-}" ] && files="$(git diff --name-only "$1" "$2" 2>/dev/null)"; then
  printf '%s\n' "$files" | watched || answer=false
fi
echo "assistant=$answer"
if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "assistant=$answer" >> "$GITHUB_OUTPUT"; fi
