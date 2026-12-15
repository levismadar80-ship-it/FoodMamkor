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
  case "$1" in
    --title) title="$2"; shift 2 ;;
    --labels) labels="$2"; shift 2 ;;
    *) echo "unknown arg $1" >&2; exit 3 ;;
  esac
done
[[ -f "$body" ]] || { echo "usage: $0 <body-file> [--title t] [--labels a,b]" >&2; exit 3; }

root="$(git rev-parse --show-toplevel)"; cd "$root"
head_ref="$(git branch --show-current)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
jq -n --rawfile b "$body" --arg t "$title" --arg h "$head_ref" --arg l "$labels" '
  {pull_request: {number: 0, title: $t, body: $b, draft: false,
    labels: ($l | split(",") | map(select(length > 0)) | map({name: .})),
    head: {ref: $h}, base: {ref: "staging"}}}' > "$tmp/event.json"

# The guards fetch and deepen the base on every run, because CI starts from a
# shallow clone. Here that is one network fetch per guard, and in a shallow
# local clone each --deepen=100 grows the history again (measured: ~45 s per
# guard). So fetch once, deepen until the merge base is reachable, and give the
# guards a git whose `fetch` does nothing. Every other git command is the real one.
git fetch --quiet --no-tags origin staging 2>/dev/null || true
for _ in 1 2 3 4 5; do
  git merge-base origin/staging HEAD >/dev/null 2>&1 && break
  git fetch --quiet --no-tags --deepen=200 origin 2>/dev/null || break
done
real_git="$(command -v git)"
mkdir -p "$tmp/bin"
cat >"$tmp/bin/git" <<SHIM
#!/usr/bin/env bash
[[ "\${1:-}" == "fetch" ]] && exit 0
exec "$real_git" "\$@"
SHIM
chmod +x "$tmp/bin/git"
fail=0
for g in $(grep -lE 'GITHUB_EVENT_PATH|_PR_BODY' scripts/checks/*.sh | sort); do
  name="$(basename "$g" .sh)"
  # run-all.sh skips a guard without +x too; say so instead of hiding it.
  [[ -x "$g" ]] || { echo "SKIP $name (not executable, CI does not run it either)"; continue; }
  out="$(PATH="$tmp/bin:$PATH" GITHUB_EVENT_NAME=pull_request GITHUB_EVENT_PATH="$tmp/event.json" \
         GITHUB_BASE_REF=staging GITHUB_HEAD_REF="$head_ref" \
         bash "$g" 2>&1)"; rc=$?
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
