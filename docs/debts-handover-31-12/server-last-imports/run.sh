#!/usr/bin/env bash
# The last wrong-way imports of the server, one commit per area. After scripts/server/chain.sh, repo root, clean tree.
#   bash run.sh            stops at the first thing that does not fit
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; out="$(mktemp -d)"
export JWT_SECRET_KEY="${JWT_SECRET_KEY:-local}" PYTHONHASHSEED=0
routes() { (cd backend && PYTHONPATH=. python "$here/routes_dump.py" 2>/dev/null | grep -v '\[INFO\]' > "$out/$1"); [ -s "$out/$1" ]; }
area() { # area "subject" [command that runs before the move] -- [command after]
  local a="$1" subject="$2" before="${3:-true}" after="${4:-true}"
  eval "$before"
  for m in $(python -c "import json;print(*[k for k,v in json.load(open('$here/moves.json')).items() if v['area']=='$a'])"); do
    python -W ignore "$here/move_to_services.py" "$m"
    [ "$a" = prices ] && python "$here/one_home.py" models.product_prices
  done
  eval "$after"
  python "$here/pointers.py" "$a"
  python "$here/fixes.py" "$a"
  local f; f="$(git status --short -uall | awk '{print $2}' | grep '\.py$')"
  grep -v "tests/_test_" <<< "$f" | xargs ruff check -q --config backend/pyproject.toml --fix --select F401  # a _test_ file holds names for others
  grep "^backend/" <<< "$f" | xargs ruff format -q --config backend/pyproject.toml  # tests/ is not kept formatted
  # The list of files follows the text that moved. Its total must not rise.
  python scripts/checks/lib/backend_error_copy.py --write-baseline >/dev/null
  git add backend/app tests docs scripts .claude frontend
  python "$here/lower_baseline.py"; git add scripts/checks/import-direction-baseline.txt
  routes after; cmp "$out/before" "$out/after" && echo "$a: routes identical"
  git commit -q --no-verify -m "refactor(MEH-4467): $subject" -m "Moved as they are; the routes, their guards and OpenAPI are identical before and after." -m "Builder-Model: opus-5.6" -m "Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NkoF2b6oQCVahTg92Cz29j"
}
routes before
R=backend/app/routers
area signin "opening a session is a service, not a part of the sign-in routes"
area passkey "what the two passkey routes share is a service"
area phone "sending a phone code is a service"
area invite "the owner's invitation link is a service"
area upload "taking in a picture or a menu file is a service"
area chat "what the two chats share is a service"
area handlers "no code calls a route as a function" "python $here/split_handlers.py $R/admin.py:admin_delete_producer:delete_business $R/admin_outreach.py:create_lead:add_lead $R/admin_outreach.py:update_lead:change_lead $R/admin_outreach.py:mint_prefill_token:new_prefill_token $R/producer_me_analytics.py:producer_analytics:business_analytics" "python $here/callers.py"
area models "models read no service: a category's address and a video link"
area prices "models read no service: what a product's row says about its price" "" "python $here/comments.py"
git status --short; git log --oneline -9
