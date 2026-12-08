#!/usr/bin/env bash
#
# Module:   merge-staging.sh
# Purpose:  Rule 25's pre-push sync in one command: fetch, merge origin/staging
#           into the current branch, and settle the conflicts that are
#           mechanical, the way package managers settle lockfiles.
#             - frontend/messages/*.json: a three-way merge by key
#               (scripts/git-json-merge.mjs), so two branches that add
#               different keys merge cleanly.
#             - generated files (docs/CODE_INDEX.md, backend/openapi.json,
#               frontend/lib/generated/*): kept from this branch during the
#               merge, then regenerated from the merged sources.
#           A real conflict (code, or one message key with two values) stops
#           the script with the list, as `git merge` does.
# Does NOT: run on GitHub's merge button or Mergify: GitHub ignores merge
#           drivers. It never rebases, resets or force-pushes, and it does not
#           push.
# Related:  .gitattributes (merge=json3 / merge=regen), scripts/git-json-merge.mjs,
#           scripts/checks/openapi-codegen-drift-guard.sh (--write regenerates
#           the API chain), tests/test_meh3604_code_index.py (UPDATE_CODE_INDEX=1).
# History:  MEH-4440 (Sapir 08/12: merges and conflicts done smarter).
#
# USAGE  bash scripts/merge-staging.sh
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)" || exit 2
cd "$ROOT" || exit 2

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
git config merge.regen.driver "true"

git fetch origin staging || { echo "merge-staging: fetch failed" >&2; exit 2; }

before="$(git rev-parse HEAD)"
git merge --no-edit origin/staging
merge_rc=$?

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
    echo "merge-staging: API chain regenerated (openapi.json, lib/generated)."
  else
    regen_failed+=("API chain: bash scripts/checks/openapi-codegen-drift-guard.sh --write (log /tmp/merge-staging-api.log)")
  fi
fi
if true; then
  if UPDATE_CODE_INDEX=1 "$PY" -m pytest -q --noconftest tests/test_meh3604_code_index.py >/tmp/merge-staging-index.log 2>&1; then
    echo "merge-staging: docs/CODE_INDEX.md regenerated."
  else
    regen_failed+=("code index: UPDATE_CODE_INDEX=1 pytest --noconftest tests/test_meh3604_code_index.py (log /tmp/merge-staging-index.log)")
  fi
fi

regen_files=(docs/CODE_INDEX.md backend/openapi.json frontend/lib/generated)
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
  echo "  CI catches a stale CODE_INDEX.md; it does NOT catch an openapi.json that" >&2
  echo "  is stale against the backend (drift guard Tier C runs only locally)." >&2
  echo "  Run these where the tools exist, commit, then push:" >&2
  printf '  %s\n' "${regen_failed[@]}" >&2
  exit 1
fi
echo "merge-staging: done. Push when ready."
