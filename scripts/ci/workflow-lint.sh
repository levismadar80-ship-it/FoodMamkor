#!/usr/bin/env bash
# workflow-lint.sh — actionlint + zizmor on the workflow files a PR changes,
# failing only on what the PR adds (MEH-4467, Sapir 21/12/2026).
#
# WHY: Add an independent check without removing existing controls:
#   - actionlint  : syntax, expressions, shellcheck inside run: blocks.
#   - zizmor      : security audits (template injection, excessive
#                   permissions, dangerous triggers, credential persistence).
# This is what GitHub's own docs and the zizmor project recommend for every
# repo with Actions.
#
# HOW: the repo has older findings (about 20 actionlint, 70 zizmor on 21/12).
# Failing on them would block every small workflow edit, so the script runs
# each tool on the base version and the head version of each changed file and
# compares counts per (file, rule). It FAILS when a count grows:
#   - actionlint : any kind (syntax, expression, shellcheck, ...)
#   - zizmor     : severity High (zizmor's `error[...]`), and `artipacked` (a
#                  checkout that keeps the token on disk; Medium, MEH-4252)
# Any other new medium zizmor finding is printed as a ::warning:: and does not fail.
# A new file has no base, so everything in it counts as added.
#
# USAGE   bash scripts/ci/workflow-lint.sh [<base-ref>]   (default origin/staging)
# EXIT    0 nothing added · 1 a finding added · 2 a tool could not run
# NEEDS   uvx (astral-sh/setup-uv in CI). shellcheck on PATH is used by
#         actionlint when present (it is on GitHub's ubuntu runners).
# SAFE    reads only; writes to a temp dir it removes.

set -uo pipefail

BASE="${1:-origin/staging}"
ZIZMOR="zizmor==1.33.1"
ACTIONLINT="actionlint-py==1.7.12.25"

changed="$(git diff --name-only --diff-filter=AMR "$BASE"...HEAD -- \
  '.github/workflows/*.yml' '.github/workflows/*.yaml' \
  '.github/actions/**/action.yml' '.github/actions/**/action.yaml')" || {
  echo "::error::Could not compare workflow files with $BASE"
  exit 2
}

if [ -z "$changed" ]; then
  echo "workflow-lint: no workflow file changed against $BASE"
  exit 0
fi

mapfile -t files <<< "$changed"

tmp="$(mktemp -d)" || exit 2
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/base" "$tmp/head"

# Copy both versions to the same relative path, so keys match.
base_files=()
for f in "${files[@]}"; do
  mkdir -p "$tmp/head/$(dirname "$f")"
  cp "$f" "$tmp/head/$f" || exit 2
  if git cat-file -e "$BASE:$f" 2>/dev/null; then
    mkdir -p "$tmp/base/$(dirname "$f")"
    git show "$BASE:$f" > "$tmp/base/$f" || exit 2
    base_files+=("$f")
  fi
done

# keys <dir> <tool> <files...> -> one line per finding: "file|rule|severity"
keys() {
  local dir="$1" tool="$2"; shift 2
  [ "$#" -eq 0 ] && return 0
  (
    cd "$dir" || exit 2
    case "$tool" in
      actionlint)
        out="$(uvx -q --from "$ACTIONLINT" actionlint -format '{{json .}}' "$@" 2>"$tmp/err")"
        rc=$?
        # actionlint exits 1 when it found something, >1 when it failed.
        [ "$rc" -gt 1 ] && { cat "$tmp/err" >&2; exit 2; }
        printf '%s' "${out:-[]}" | jq -r '.[] | "\(.filepath)|\(.kind)|error"'
        ;;
      zizmor)
        out="$(uvx -q "$ZIZMOR" --offline --format json-v1 "$@" 2>"$tmp/err")"
        rc=$?
        # zizmor exits 10+ when it found something, 1-9 when it failed.
        if [ "$rc" -ne 0 ] && [ "$rc" -lt 10 ]; then cat "$tmp/err" >&2; exit 2; fi
        printf '%s' "${out:-[]}" | jq -r '.[] |
          "\(.locations[0].symbolic.key.Local.verbatim_path // .locations[0].symbolic.key.Local.given_path)|\(.ident)|\(.determinations.severity)"'
        ;;
    esac
  )
}

status=0
for tool in actionlint zizmor; do
  keys "$tmp/head" "$tool" "${files[@]}" > "$tmp/$tool.head" || { echo "::error::$tool could not run"; exit 2; }
  keys "$tmp/base" "$tool" "${base_files[@]}" > "$tmp/$tool.base" || { echo "::error::$tool could not run on $BASE"; exit 2; }
  # Count per key on each side; print keys whose count grew.
  while IFS='|' read -r file rule sev grew; do
    if [ "$tool" = actionlint ] || [ "$sev" = High ] || [ "$rule" = artipacked ]; then
      echo "::error file=$file::$tool $rule ($sev): $grew new finding(s) in this PR"
      status=1
    else
      echo "::warning file=$file::$tool $rule ($sev): $grew new finding(s) in this PR"
    fi
  done < <(awk -F'|' 'FILENAME==ARGV[1]{b[$0]++; next} {h[$0]++} END{for(k in h) if(h[k]>b[k]) print k "|" h[k]-b[k]}' \
             "$tmp/$tool.base" "$tmp/$tool.head")
  echo "workflow-lint: $tool head=$(wc -l < "$tmp/$tool.head") base=$(wc -l < "$tmp/$tool.base") findings on ${#files[@]} changed file(s)"
done

if [ "$status" -ne 0 ]; then
  echo "workflow-lint: this PR adds findings. Run the tool on the file to see each one with its line:"
  echo "  uvx --from $ACTIONLINT actionlint <file>      uvx $ZIZMOR <file>"
fi
exit "$status"
