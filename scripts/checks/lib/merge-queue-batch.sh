#!/usr/bin/env bash
# Module:   lib/merge-queue-batch.sh (sourced, not run)
# Purpose:  is_merge_queue_batch — true only on the draft PR that Mergify opens
#           to test a batch of queued PRs together (MEH-4440, batches since
#           13/12). Guards that judge ONE PR's body or the shape of its diff
#           (evidence lines, «CHANGELOG only in a docs PR») skip there: every
#           member PR already passed them, at .mergify.yml's queue_conditions,
#           which include `Repo guards`. The batch's own diff is the union of
#           its members and its body is Mergify's, so judging it again would
#           only red a batch whose members are all clean.
# Why both tests: the branch name alone is not enough, a person or a thread
#           could name a branch mergify/merge-queue/x to skip the guards. The
#           PR must also be opened by Mergify's app (pull_request.user.login
#           in the event payload), which no one else can be.
# Touches:  nothing; reads GITHUB_HEAD_REF and GITHUB_EVENT_PATH.
is_merge_queue_batch() {
  case "${GITHUB_HEAD_REF:-}" in mergify/merge-queue/*) ;; *) return 1 ;; esac
  local ev="${GITHUB_EVENT_PATH:-}"
  [ -n "$ev" ] && [ -r "$ev" ] || return 1
  python3 - "$ev" <<'PY' || return 1
import json, sys
try:
    pr = json.load(open(sys.argv[1])).get("pull_request") or {}
except Exception:
    sys.exit(1)
sys.exit(0 if (pr.get("user") or {}).get("login") == "mergify[bot]" else 1)
PY
}
