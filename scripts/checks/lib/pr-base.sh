#!/usr/bin/env bash
# Module:   lib/pr-base.sh (sourced, not run; needs lib/merge-queue-batch.sh)
# Purpose:  pr_base: prints the commit one PR into staging is compared with, so
#           a guard can judge what this PR changed. Returns 1 where one PR
#           cannot be judged on its own: a Mergify batch, a hand-made merge
#           train, a release, a back-merge, a push. Prints "unresolved" when it
#           is a PR but the base commit is missing from the checkout; the
#           caller must fail then.
#           A train and a back-merge are known by their branch name only, so a
#           limit that must hold for them too asks `pr_base any-name`: a name
#           then skips nothing.
# Touches:  nothing; reads git and the GITHUB_* variables.
# History:  24/12/2026: moved out of file-size-ratchet.sh when
#           always-loaded-rules-cap-guard.sh needed the same answer.
pr_base() {
  local parents
  parents="$(git cat-file -p HEAD | grep -c '^parent ' || true)"
  if [ "${GITHUB_EVENT_NAME:-}" = "pull_request" ]; then
    if [ "${1:-}" != "any-name" ]; then
      case "${GITHUB_HEAD_REF:-}" in main | *-train | *-train-* | *-backmerge-* | *-back-merge-*) return 1 ;; esac
    fi
    [ "${GITHUB_BASE_REF:-}" = "staging" ] && ! is_merge_queue_batch || return 1
    [ "$parents" = "2" ] && git rev-parse --verify --quiet 'HEAD^1^{commit}' && return 0
    echo "unresolved"; return 0
  fi
  [ -z "${GITHUB_EVENT_NAME:-}" ] || return 1
  git merge-base HEAD origin/staging 2>/dev/null || return 1
}
