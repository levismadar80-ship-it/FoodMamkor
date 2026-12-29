#!/usr/bin/env bash
#
# Module:   train-members-guard.sh
# Purpose:  BLOCKING. A merge train's PR body lists every PR it carries with
#           the commit it took, so close-train-members.yml can close the
#           members when the train lands (MEH-4440, Sapir 26/12/2026: «אז איך
#           תדע לשים את החוק הזה פעם הבאה»). Its `Skills:` line names the
#           merge-train skill (MEH-4467, Sapir 29/12/2026: «ואיך תזכור להשתמש
#           בו כל פעם?»); pr_skills_gate.py checks that a named skill really ran.
# Touches:  nothing; reads the PR body and branch name.
# Does NOT: check that the commit is the one the train really took.
# Related:  scripts/pr/close-train-members.py (owns the line format; `--list`
#           prints the lines), .github/workflows/close-train-members.yml.
#
# A train is a branch named …-merge-train-… or …-train-<number>, or a body with a
# «## Members» section. Overrides for local runs: TRAIN_PR_BODY, TRAIN_PR_BRANCH.
set -uo pipefail

here="$(dirname "${BASH_SOURCE[0]}")"
. "$here/lib/merge-queue-batch.sh"
if is_merge_queue_batch; then
  echo "train-members-guard: skipped — Mergify batch PR; the train passed it on its own"
  exit 0
fi

event_field() {
  python3 -I -c '
import json, sys
pr = json.load(open(sys.argv[1], encoding="utf-8")).get("pull_request")
if pr is None:
    sys.exit(3)
print(pr["head"]["ref"] if sys.argv[2] == "branch" else pr.get("body") or "")
' "${GITHUB_EVENT_PATH:-/nonexistent}" "$1" 2>/dev/null
}

is_train() { # branch body
  grep -qE 'merge-train(-|$)|-train-[0-9]+(-|$)' <<<"$1" || grep -qiE '^## members[[:space:]]*$' <<<"$2"
}

# check <branch> <body>: 0 fine or not a train, 1 a line is missing.
check() {
  is_train "$1" "$2" || { echo "train-members-guard: OK — not a merge train."; return 0; }
  local out
  if ! grep -qiE '^\**skills:.*(^|[^a-z0-9-])merge-train($|[^a-z0-9-])' <<<"$2"; then
    echo "train-members-guard: FAIL — a merge train's «Skills:» line does not name merge-train."
    echo "  Run the skill (.agents/skills/merge-train), follow it, then name it on that line."
    return 1
  fi
  if out="$(python3 "$here/../pr/close-train-members.py" --check <<<"$2")"; then
    echo "train-members-guard: OK — every member names its commit."; return 0
  fi
  echo "train-members-guard: FAIL — the train's «## Members» section is not complete:"
  sed 's/^/  /' <<<"$out"
  echo "  Write the lines with: python scripts/pr/close-train-members.py --list <pr>@<commit> …"
  return 1
}

self_test() {
  local bad=0 sha=0f3c9a1b2d4e s=$'Skills: simplify, merge-train\n'
  expect() { # name want branch body
    local got=0; check "$3" "$4" >/dev/null 2>&1 || got=1
    if [ "$got" = "$2" ]; then echo "  [ok] $1"; else echo "  [XX] $1: got $got, expected $2"; bad=1; fi
  }
  expect "ordinary PR"                       0 feature/meh-1-map $'Closes MEH-1\n- #12 mentioned'
  expect "«training» is not a train"         0 feature/meh-1-training-page 'Closes MEH-1'
  expect "a PR about trains"                 0 feature/meh-4440-close-train-members 'Closes MEH-4440'
  expect "two PRs on one line"               1 feature/meh-1-train-42 "$s## Members"$'\n'"- #12, #13: a @$sha"
  expect "train, every line with a commit"   0 feature/meh-1-merge-train-42 "$s## Members"$'\n'"- #12 a @$sha"$'\n'"- #13 b @$sha"
  expect "same, CRLF body"                   0 feature/meh-1-merge-train-42 "$s## Members"$'\r\n'"- #12 a @$sha"$'\r'
  expect "train with no Members section"     1 feature/meh-1-merge-train-42 "${s}Closes MEH-1"
  expect "train with an empty section"       1 feature/meh-1-train-42 "$s"$'## Members\n\n## Evidence'
  expect "one line without a commit"         1 feature/meh-1-train-42 "$s## Members"$'\n'"- #12 a @$sha"$'\n'"- #13 b"
  expect "Members section on another branch" 1 feature/meh-1-many "$s"$'## Members\n- #12 a'
  # The shape of train 41's body (PR 7945): members listed with no commit.
  expect "real train 41 shape"               1 feature/meh-4467-merge-train-41 "$s"$'## Members\n- #7778 title\n- #7946 title'
  expect "a full train that names no skill"  1 feature/meh-1-merge-train-42 "## Members"$'\n'"- #12 a @$sha"
  expect "another skill with a longer name"  1 feature/meh-1-merge-train-42 "Skills: my-merge-train-x"$'\n'"## Members"$'\n'"- #12 a @$sha"
  return "$bad"
}

log="$(self_test)" || { echo "$log"; echo "train-members-guard: SELF-TEST FAILED — the guard itself is broken."; exit 1; }
if [ "${1:-}" = "--self-test" ]; then echo "$log"; exit 0; fi

if [ -n "${TRAIN_PR_BODY+x}" ]; then
  body="$TRAIN_PR_BODY"; branch="${TRAIN_PR_BRANCH:-}"
else
  body="$(event_field body)" || { echo "train-members-guard: not a pull-request context — nothing to check."; exit 0; }
  branch="$(event_field branch)"
fi
check "$branch" "$body"
