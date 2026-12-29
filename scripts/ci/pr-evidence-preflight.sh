#!/usr/bin/env bash
# Module: pr-evidence-preflight
# Purpose: Reuse CI's PR-body guards against committed local changes. No API or fetch.
# Usage: bash scripts/ci/pr-evidence-preflight.sh BODY_FILE BASE [LABELS_FILE] [PR_NUMBER]
set -euo pipefail
# Block lazy object fetching from partial clones and disable all Git transports.
export GIT_NO_LAZY_FETCH=1 GIT_ALLOW_PROTOCOL=""
# Git diffs are UTF-8. Native Windows Python can otherwise read the pipe as
# cp1252 and silently skip both Hebrew-copy checks.
export PYTHONUTF8=1 PYTHONIOENCODING=utf-8

die() { printf 'preflight: %s\n' "$*" >&2; exit 2; }
if [[ ${1:-} == --help ]]; then
  sed -n '2,4s/^# //p' "${BASH_SOURCE[0]}"
  exit 0
fi
[[ $# -ge 2 && $# -le 4 ]] || die "usage: $0 BODY_FILE BASE [LABELS_FILE] [PR_NUMBER]"
body_file=$1
base_ref=$2
labels_file=${3:-}
pr_number=${4:-}
[[ -f "$body_file" && -r "$body_file" ]] || die "body file is absent or unreadable"
[[ -z "$labels_file" || ( -f "$labels_file" && -r "$labels_file" ) ]] || die "labels file is unreadable"
[[ -z "$pr_number" || "$pr_number" =~ ^[1-9][0-9]*$ ]] || die "PR number must be a positive integer"

# Read user-supplied files before changing to the root; they may be relative to cwd.
body=$(cat -- "$body_file") || die "cannot read body file"
labels=""
if [[ -n "$labels_file" ]]; then
  labels=$(cat -- "$labels_file") || die "cannot read labels file"
fi
root=$(git rev-parse --show-toplevel 2>/dev/null) || die "run from the repository"
cd -- "$root"
head=$(git rev-parse --verify HEAD^{commit} 2>/dev/null) || die "HEAD does not identify a commit"
base=$(git rev-parse --verify --end-of-options "$base_ref^{commit}" 2>/dev/null) || die "base '$base_ref' is not a local commit"
git merge-base "$base" "$head" >/dev/null || die "base and HEAD have no local merge base"
tracked=$(git --no-optional-locks status --porcelain --untracked-files=no) || die "cannot check worktree state"
[[ -z "$tracked" ]] || die "commit tracked changes first (preflight checks committed HEAD)"
range="$base...$head"
all_files=$(git diff --no-ext-diff --no-textconv --name-only "$range" --) || die "cannot list changed paths"
evidence_files=$(git diff --no-ext-diff --no-textconv --name-only --diff-filter=d "$range" --) || die "cannot list non-deleted paths"
he_diff=$(git diff --no-ext-diff --no-textconv --unified=0 "$range" -- frontend/messages/he.json) || die "cannot read the Hebrew diff"

# Do not inherit GitHub metadata/fixtures that make the guards skip this ordinary
# local feature check. Set every file-list or diff override even when empty.
unset GITHUB_EVENT_PATH GITHUB_HEAD_REF GITHUB_BASE_REF GITHUB_EVENT_NAME
unset PR_EVIDENCE_HEAD PR_EVIDENCE_BASE PR_EVIDENCE_TODAY GUARD_TODAY HEBREW_COPY_TODAY HEBREW_COPY_ADDED
failed=0
run_guard() { "$@" || failed=1; }
run_guard env PR_EVIDENCE_BODY="$body" PR_EVIDENCE_LABELS="$labels" \
  PR_EVIDENCE_FILES="$evidence_files" PR_EVIDENCE_ALL_FILES="$all_files" \
  PR_EVIDENCE_HE_ADDED="$he_diff" bash scripts/checks/pr-evidence-guard.sh
run_guard env LINEAR_CLOSE_PR_BODY="$body" bash scripts/checks/linear-close-line-guard.sh
run_guard env BIG_SITES_PR_BODY="$body" BIG_SITES_CHANGED="$all_files" bash scripts/checks/big-sites-guard.sh
run_guard env REAL_DATA_PR_BODY="$body" REAL_DATA_CHANGED="$all_files" bash scripts/checks/real-data-guard.sh
run_guard env BUSINESS_TYPES_PR_BODY="$body" BUSINESS_TYPES_CHANGED="$all_files" \
  BUSINESS_TYPES_PR_NUMBER="$pr_number" bash scripts/checks/business-types-guard.sh
look_diff=$(git diff --no-ext-diff --no-textconv --unified=0 "$range" -- 'frontend/app/*.js' \
  'frontend/app/*.jsx' 'frontend/app/*.tsx' 'frontend/app/*.css' 'frontend/components/*.js' \
  'frontend/components/*.jsx' 'frontend/components/*.tsx' 'frontend/components/*.css' \
  'frontend/tailwind.*') || die "cannot read the screens' diff"
run_guard env THREE_SCREENS_PR_BODY="$body" THREE_SCREENS_DIFF="$look_diff" \
  THREE_SCREENS_PR_NUMBER="$pr_number" bash scripts/checks/three-screens-guard.sh
run_guard env HEBREW_COPY_PR_BODY="$body" HEBREW_COPY_RANGE="$range" bash scripts/checks/hebrew-copy-skills-guard.sh

workflow_list=$(git diff --no-ext-diff --no-textconv --name-only -z --diff-filter=d "$range" -- .github/workflows/ | {
  while IFS= read -r -d '' path; do
    # Reject unsupported control characters instead of splitting them later.
    case "$path" in *[[:cntrl:]]*) exit 2 ;; esac
    case "$path" in
      .github/workflows/*.yml|.github/workflows/*.yaml)
        case "${path#.github/workflows/}" in */*) ;; *) printf '%s\n' "$path" ;; esac ;;
    esac
  done
}) || die "cannot list changed workflow files"
if [[ -n "$workflow_list" ]]; then
  if command -v actionlint >/dev/null 2>&1; then
    mapfile -t workflow_files <<< "$workflow_list"
    run_guard actionlint "${workflow_files[@]}"
  else
    printf '%s\n' 'preflight: workflow changed, but actionlint is not installed. Install a verified upstream release and retry.' >&2
    failed=1
  fi
fi

if [[ "$failed" -eq 0 ]]; then
  echo "preflight: local checks passed; verify evidence truth and access separately, then run required CI."
else
  echo "preflight: one or more local checks did not pass." >&2
fi
exit "$failed"
