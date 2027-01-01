#!/usr/bin/env bash
# check-body.sh — run every repo guard that reads the PR body, locally, before
# the PR is opened or its body edited.
#
# Usage: bash scripts/pr/check-body.sh <body-file> [--title "<title>"] [--labels a,b]
#        (from the PR's branch; the diff is origin/staging...HEAD)
#
# Why: each body or label edit on a ready PR re-runs CI (workflow rule 46), and
# a guard that reads the body (Skills:, Big sites, Real data:, Announced:,
# Reviewer:, Closes …) fails only after the push. This runs the same guards on
# a body file first, so the PR opens with a body that passes.
#
# How: it writes a pull_request event JSON (body, title, labels, head and base
# refs) to a temp file and runs each guard in scripts/checks/ whose source
# reads GITHUB_EVENT_PATH or a *_PR_BODY override, with the same environment CI
# gives it. The guard list is discovered, not hard-coded, so a new body guard
# is picked up without editing this file. Guards that need nothing from the
# body run in scripts/checks/run-all.sh and in scripts/prepush.sh.
#
# Output: one line per guard: PASS, WARN (exit 0 but the guard warned: a
# warn-only guard, or one before its blocking date; the warning lines follow),
# FAIL (the guard's own message, up to 12 lines) or SKIP (not executable).
# Exit 0 no FAIL, 1 any FAIL, 3 usage error.
set -uo pipefail

body="${1:-}"; shift || true
title="chore: local body check"; labels=""
while [[ $# -gt 0 ]]; do
  if [[ "$1" == "--title" || "$1" == "--labels" ]] && [[ $# -lt 2 || "$2" == --* ]]; then
    echo "$1 requires an argument" >&2; exit 3
  fi
  case "$1" in
    --title) title="$2"; shift 2 ;;
    --labels) labels="$2"; shift 2 ;;
    *) echo "unknown arg $1" >&2; exit 3 ;;
  esac
done
[[ -f "$body" ]] || { echo "usage: $0 <body-file> [--title t] [--labels a,b]" >&2; exit 3; }

[[ "$body" = /* ]] || body="$PWD/$body"
root="$(git rev-parse --show-toplevel)" && cd "$root" || exit 3
head_ref="$(git branch --show-current)"
[[ -n "$head_ref" ]] || { echo "switch to the PR branch before checking its body" >&2; exit 3; }
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
jq -n --rawfile b "$body" --arg t "$title" --arg h "$head_ref" --arg l "$labels" '
  {pull_request: {number: 0, title: $t, body: $b, draft: false,
    labels: ($l | split(",") | map(select(length > 0)) | map({name: .})),
    head: {ref: $h}, base: {ref: "staging"}}}' > "$tmp/event.json" || exit 3

# Prefer one verified base snapshot over a fetch per guard. A shallow clone
# runs the original Git commands: ancestry-sensitive guards can need history
# beyond the merge base, so do not pretend that a deepening completed.
if ! git fetch --quiet --no-tags origin +refs/heads/staging:refs/remotes/origin/staging; then
  echo "cannot verify the current origin/staging; no guards ran" >&2
  exit 3
fi
base_sha="$(git rev-parse --verify 'refs/remotes/origin/staging^{commit}')" || exit 3
head_sha="$(git rev-parse --verify 'HEAD^{commit}')" || exit 3
for _ in 1 2 3 4 5; do
  git merge-base "$base_sha" "$head_sha" >/dev/null 2>&1 && break
  git fetch --quiet --no-tags --deepen=200 origin 2>/dev/null || break
done
if ! git merge-base "$base_sha" "$head_sha" >/dev/null 2>&1; then
  echo "cannot resolve the merge base with origin/staging; no guards ran" >&2
  exit 3
fi
merge_base="$(git merge-base "$base_sha" "$head_sha")"
real_git="$(command -v git)" || exit 3
local_path="$PATH"
if [[ "$(git rev-parse --is-shallow-repository)" == false ]]; then
  mkdir -p "$tmp/bin" || exit 3
  cat >"$tmp/bin/git" <<'SHIM'
#!/usr/bin/env bash
# Emulate only the known staging fetches in a complete checkout. Some of the
# real guards read FETCH_HEAD; answer those exact forms with the pinned base,
# without writing shared Git metadata that another task could overwrite.
# `origin base` is reuse-line-guard's self-test, whose sample repo has no origin.
case "$*" in
  'fetch --no-tags --quiet --depth=50 origin staging'|\
  'fetch --no-tags --quiet --depth=100 origin staging'|\
  'fetch --no-tags --quiet --depth=100 origin refs/heads/staging'|\
  'fetch --no-tags --quiet --depth=200 origin staging'|\
  'fetch --no-tags --quiet --depth=100 origin base'|\
  'fetch --no-tags --quiet --deepen=100'|\
  'fetch --no-tags --quiet --deepen=100 origin refs/heads/staging'|\
  'fetch --no-tags --quiet --deepen=200')
    exit 0 ;;
  # CI checks out a merge of the PR, and lib/pr-base.sh reads the base from its
  # first parent. Here HEAD is the branch, so its base is the merge base. A
  # guard's own sample repo has another folder and gets the real answer.
  'cat-file -p HEAD')
    [[ "$PWD" == "$LOCAL_BODY_ROOT" ]] &&
      { printf 'parent %s\n' "$LOCAL_BODY_MERGE_BASE" "$LOCAL_BODY_HEAD_SHA"; exit 0; } ;;
  'rev-parse --verify --quiet HEAD^1^{commit}')
    [[ "$PWD" == "$LOCAL_BODY_ROOT" ]] && { printf '%s\n' "$LOCAL_BODY_MERGE_BASE"; exit 0; } ;;
  'rev-parse FETCH_HEAD'|\
  'rev-parse --verify FETCH_HEAD^{commit}'|\
  'rev-parse --verify --quiet FETCH_HEAD^{commit}')
    printf '%s\n' "$LOCAL_BODY_BASE_SHA"; exit 0 ;;
esac
if [[ "${1:-}" == fetch ]]; then
  printf 'unsupported local-body fetch: %s\n' "$*" >> "$LOCAL_BODY_FETCH_ERRORS"
  exit 125
fi
exec "$LOCAL_BODY_REAL_GIT" "$@"
SHIM
  chmod +x "$tmp/bin/git" || exit 3
  local_path="$tmp/bin:$PATH"
fi
fail=0
for g in $(grep -lE 'GITHUB_EVENT_PATH|_PR_BODY' scripts/checks/*.sh | sort); do
  name="$(basename "$g" .sh)"
  # run-all.sh skips a guard without +x too; say so instead of hiding it.
  [[ -x "$g" ]] || { echo "SKIP $name (not executable, CI does not run it either)"; continue; }
  : > "$tmp/fetch-errors"
  out="$(env -i PATH="$local_path" HOME="$HOME" LANG="${LANG:-C.UTF-8}" \
         LOCAL_BODY_REAL_GIT="$real_git" LOCAL_BODY_BASE_SHA="$base_sha" \
         LOCAL_BODY_FETCH_ERRORS="$tmp/fetch-errors" \
         LOCAL_BODY_ROOT="$root" LOCAL_BODY_MERGE_BASE="$merge_base" LOCAL_BODY_HEAD_SHA="$head_sha" \
         GITHUB_EVENT_NAME=pull_request GITHUB_EVENT_PATH="$tmp/event.json" \
         GITHUB_BASE_REF=staging GITHUB_HEAD_REF="$head_ref" \
         GITHUB_REF="refs/heads/$head_ref" GITHUB_SHA="$head_sha" \
         bash "$g" 2>&1)"; rc=$?
  if [[ -s "$tmp/fetch-errors" ]]; then
    rc=125
    out="$out"$'\n'"$(cat "$tmp/fetch-errors")"
  fi
  if [[ "$(git rev-parse --verify 'refs/remotes/origin/staging^{commit}' 2>/dev/null)" != "$base_sha" ||
        "$(git rev-parse --verify HEAD 2>/dev/null)" != "$head_sha" ]]; then
    echo "staging or HEAD changed while checking $name; retry the preflight" >&2
    exit 3
  fi
  if [[ $rc -eq 0 ]] && grep -qE '::warning::|WARNING' <<<"$out"; then
    # A warn-only guard exits 0 but still names a missing line; show it.
    echo "WARN $name"
    grep -E '::warning::|WARNING' <<<"$out" | head -n 6 | sed 's/^/    /'
  elif [[ $rc -eq 0 ]]; then
    echo "PASS $name"
  else
    fail=1; echo "FAIL $name"
    grep -vE '^\s*$' <<<"$out" | tail -n 12 | sed 's/^/    /'
  fi
done
exit $fail
