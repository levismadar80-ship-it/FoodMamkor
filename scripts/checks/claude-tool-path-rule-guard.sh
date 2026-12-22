#!/usr/bin/env bash
#
# Module:   claude-tool-path-rule-guard.sh
# Purpose:  Fail when a workflow or action under .github lets Claude Code write a file with a
#           `Write(<path>)` rule. Claude Code checks file writes, the Write
#           tool's included, against `Edit(<path>)` rules only, so a
#           `Write(<path>)` allow rule matches nothing and every write is
#           refused. The step still ends green, with no file.
# Does NOT: read settings.json or agent files, or judge bare `Write`.
# Related:  .github/workflows/pr-screenshots.yml (the visual reviewer).
# History:  MEH-3816, 22/12/2026: the visual reviewer never passed one PR. It
#           read the shots, was refused the answer file, and the status said
#           «no readable answer (FileNotFoundError)». Reproduced with
#           `claude -p`: Write(path) refused, Edit(path) written.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

scan() { grep -nE '(^|[^A-Za-z])(Write|MultiEdit)\([^)]' "$@" | grep -vE '^([^:]+:)?[0-9]+:[[:space:]]*#' || true; }

tmp=$(mktemp); trap 'unlink "$tmp"' EXIT
printf -- '--allowed-tools "Read(./a/**),Write(./a/b.json)"\n' > "$tmp"
[ -n "$(scan "$tmp")" ] || { echo "self-test: a Write(path) rule was not caught"; exit 1; }
printf -- '--allowed-tools "Read(./a/**),Edit(./a/b.json),Write"\n# Write(path) in a comment\n' > "$tmp"
[ -z "$(scan "$tmp")" ] || { echo "self-test: a correct rule was flagged"; exit 1; }

mapfile -t files < <(git ls-files '.github/*.yml' '.github/*.yaml')
[ "${#files[@]}" -gt 0 ] || { echo "claude-tool-path-rule-guard: no workflow files found"; exit 1; }
hits=$(scan -H "${files[@]}")
if [ -n "$hits" ]; then
  echo "$hits"
  echo "claude-tool-path-rule-guard: use Edit(<path>). Claude Code ignores a path on Write, so the write is refused."
  exit 1
fi
echo "claude-tool-path-rule-guard: OK"
