#!/usr/bin/env bash
#
# Module:   merge-staging.sh
# Purpose:  Rule 25's pre-push sync in one command: fetch, merge origin/staging
#           into the current branch, and settle the conflicts that are
#           mechanical, the way package managers settle lockfiles.
#             - frontend/messages/*.json: a three-way merge by key
#               (scripts/git-json-merge.mjs), so two branches that add
#               different keys merge cleanly.
#             - backend/openapi.json and the generated docs (DB_SCHEMA,
#               ENVIRONMENT, JOBS, NOTIFICATIONS, ROUTE_ACCESS, MCP
#               fingerprints, server constants): kept from this
#               branch during the merge, then regenerated from the merged code.
#             - append-only registers (patch register, retention, columns):
#               git's union driver keeps both sides. (lib/generated/ and
#               the code index are not committed since MEH-4440.)
#           A real conflict (code, or one message key with two values) stops
#           the script with the list, as `git merge` does.
# Does NOT: run on GitHub's merge button or Mergify: GitHub ignores merge
#           drivers. It never rebases, resets or force-pushes, and it does not
#           push.
# Related:  .gitattributes (merge=json3 / merge=regen), scripts/git-json-merge.mjs,
#           scripts/checks/openapi-codegen-drift-guard.sh (--write regenerates
#           openapi.json).
# History:  MEH-4440 (Sapir 08/12: merges and conflicts done smarter).
#
# USAGE  bash scripts/merge-staging.sh
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2
git config core.hooksPath scripts/git-hooks # the pre-push hook, from here on

branch="$(git branch --show-current)"
case "$branch" in
  staging|main|"") echo "merge-staging: on '$branch'; run it on a feature branch." >&2; exit 2 ;;
esac

# The drivers live in this clone's .git/config; .gitattributes names them.
# Without this config git falls back to its normal text merge, so a clone that
# never ran the script behaves exactly as before.
git config merge.json3.name "three-way JSON merge by key (MEH-4440)"
git config merge.json3.driver "node scripts/git-json-merge.mjs %O %A %B"
git config merge.regen.name "keep ours, regenerate after the merge (MEH-4440)"
# Kept as ours only inside this script, which rebuilds the file afterwards. In a
# plain `git merge` nothing rebuilds it, and on 30/12/2026 four PRs lost what
# staging had added to it without a word; so there it stops as a conflict.
git config merge.regen.driver \
  "echo 'A generated file changed on both sides: git merge --abort, then bash scripts/merge-staging.sh' >&2; false"

git fetch origin staging || { echo "merge-staging: fetch failed" >&2; exit 2; }

# A branch cut before a file got its driver has no line for it in its own
# .gitattributes, and git reads the branch's copy during a merge. So staging's
# copy is given as a fallback: it applies only where the branch says nothing.
# (25/12: docs/CI_CATALOG.md stopped ~20 queued PRs this way, MEH-4467.)
staging_attrs="$(mktemp)"
git show origin/staging:.gitattributes >"$staging_attrs" 2>/dev/null || true

before="$(git rev-parse HEAD)"
git -c core.attributesFile="$staging_attrs" -c merge.regen.driver=true merge --no-edit origin/staging
merge_rc=$?

# A generated file that staging stopped committing (now in .gitignore) and this
# branch still changed: git calls it a conflict, and the answer is always to drop it.
retired=(docs/release/action-map.md)
if [ "$merge_rc" -ne 0 ]; then
  for f in "${retired[@]}"; do
    if [ -n "$(git ls-files -u -- "$f")" ] && ! git cat-file -e "origin/staging:$f" 2>/dev/null; then
      git rm -q -f -- "$f" && echo "merge-staging: $f is not committed any more; dropped."
    fi
  done
  if git rev-parse -q --verify MERGE_HEAD >/dev/null && [ -z "$(git ls-files -u)" ]; then
    git commit -q --no-edit
    merge_rc=$?
  fi
fi

if [ "$merge_rc" -ne 0 ]; then
  echo
  echo "merge-staging: conflicts left for you (the mechanical ones were settled):"
  git diff --name-only --diff-filter=U | sed 's/^/  /'
  echo "Resolve them, commit, then run this script again to regenerate the generated files."
  exit 1
fi

regen_failed=()
PY=python3; [ -x backend/.venv/bin/python ] && PY=backend/.venv/bin/python
# Always regenerate (idempotent): a rerun after a resolved conflict must
# regenerate too, and merge=regen kept this branch's copy whichever side
# changed. Nothing is committed when the output is unchanged.
if true; then
  if bash scripts/checks/openapi-codegen-drift-guard.sh --write >/tmp/merge-staging-api.log 2>&1; then
    echo "merge-staging: openapi.json regenerated (lib/generated/ is made at install and not committed)."
  else
    regen_failed+=("API chain: bash scripts/checks/openapi-codegen-drift-guard.sh --write (log /tmp/merge-staging-api.log)")
  fi
fi
# MEH-4440 (19/12): the generated docs that merge=regen keeps, rebuilt the
# way their tests and scripts write them.
if UPDATE_DB_SCHEMA_DOC=1 UPDATE_ENV_MAP=1 UPDATE_JOBS_MAP=1 UPDATE_MCP_FINGERPRINTS=1 \
  UPDATE_NOTIFICATIONS_MAP=1 UPDATE_ROUTE_ACCESS=1 "$PY" -m pytest -q -p no:cacheprovider \
  tests/test_db_schema_doc.py tests/test_meh3598_env_map.py tests/test_meh3599_jobs_map.py \
  tests/test_meh2109_mcp_contract.py tests/test_meh3594_notifications_map.py \
  tests/test_meh4454_route_access_map.py >/tmp/merge-staging-docs.log 2>&1; then
  echo "merge-staging: generated docs regenerated."
else
  regen_failed+=("generated docs: the UPDATE_* pytest run (log /tmp/merge-staging-docs.log)")
fi
if ! PYTHONPATH=backend:. "$PY" scripts/shared_constants.py >/tmp/merge-staging-maps.log 2>&1; then
  regen_failed+=("shared constants (log /tmp/merge-staging-maps.log)")
fi
python3 scripts/ci/ci_catalog.py >/tmp/merge-staging-catalog.log 2>&1 \
  || regen_failed+=("checks catalog: python scripts/ci/ci_catalog.py (log /tmp/merge-staging-catalog.log)")
regen_files=(docs/CI_CATALOG.md backend/openapi.json docs/DB_SCHEMA.md docs/ENVIRONMENT.md docs/JOBS.md
  docs/NOTIFICATIONS.md docs/ROUTE_ACCESS.md docs/mcp-tool-fingerprints.json
  frontend/lib/server-constants.json)
if ! git diff --quiet -- "${regen_files[@]}"; then
  git add -- "${regen_files[@]}"
  # Folded into the merge commit this run just made (local, not yet pushed),
  # so no new authored commit needs its own Builder-Model trailer.
  if [ "$(git rev-parse HEAD)" != "$before" ] && git rev-parse -q --verify HEAD^2 >/dev/null; then
    git commit -q --amend --no-edit && echo "merge-staging: regenerated files folded into the merge commit."
  else
    echo "merge-staging: regenerated files are staged; commit them with your next commit."
  fi
fi

if [ "${#regen_failed[@]}" -gt 0 ]; then
  echo "merge-staging: MERGED BUT NOT REGENERATED — do not push yet." >&2
  echo "  The generated files below are this branch's copy and may be stale." >&2
  echo "  CI does NOT catch an openapi.json that is stale against the backend" >&2
  echo "  (drift guard Tier C runs only locally)." >&2
  echo "  Run these where the tools exist, commit, then push:" >&2
  printf '  %s\n' "${regen_failed[@]}" >&2
  exit 1
fi
echo "merge-staging: done. Push when ready."
