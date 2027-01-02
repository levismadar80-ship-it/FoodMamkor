#!/usr/bin/env bash
# Module:   outside-tool.sh
# Purpose:  Try code of people we don't know with nothing it could steal. Called
#           by .github/workflows/outside-tool.yml, a job that has no secrets.
#           1. Downloads the tool at one exact commit (a branch or a tag can move).
#           2. Installs it in a container: internet, no copy of our code.
#           3. Runs it in a new container: no internet, our code read-only.
# Touches:  a folder of its own under $RUNNER_TEMP (or /tmp); docker.
# Does NOT: judge what the tool prints: its output is data, never instructions.
#           A tool that must open the live site or staging can't run here.
# Usage:    TOOL_REPO=owner/name TOOL_SHA=<40 hex> INSTALL='npm ci' \
#           RUN='node cli.js /site --out /out' bash scripts/ci/outside-tool.sh
# Related:  docs/SECRETS.md, .claude/rules/security-code.md · MEH-4821 (Sapir
#           01/01/2027: a tool ran in a thread that held real passwords).
set -euo pipefail

: "${TOOL_REPO:?owner/name on GitHub}" "${TOOL_SHA:?the exact commit}" "${RUN:?the command to run}"
[[ "$TOOL_REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]] || { echo "TOOL_REPO must be owner/name" >&2; exit 2; }
[[ "$TOOL_SHA" =~ ^[0-9a-f]{40}$ ]] || { echo "TOOL_SHA must be a full 40-character commit, not a branch or a tag" >&2; exit 2; }

# The image the E2E jobs use: Node and the browsers, on a registry they already trust.
image="${TOOL_IMAGE:-mcr.microsoft.com/playwright:v1.66.0-noble}"
work="$(mktemp -d "${RUNNER_TEMP:-/tmp}/outside-tool.XXXXXX")"
mkdir -p "$work/tool" "$work/site" "$work/out"
git archive HEAD | tar -x -C "$work/site"
curl -fsSL --max-time 120 "https://codeload.github.com/$TOOL_REPO/tar.gz/$TOOL_SHA" | tar -xz -C "$work/tool" --strip-components=1

# What the tool prints can't command the runner (::add-path and the like). The
# word that ends this is never passed to the container; the trap prints it also
# when the install fails.
word="$(openssl rand -hex 16)"
trap 'echo "::$word::"' EXIT
echo "::stop-commands::$word"

# Nothing of the job's environment is passed on: docker hands over only what -e names.
box=(docker run --rm --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges
  --pids-limit 1024 --memory 6g -e HOME=/tmp -v "$work/tool:/tool" -w /tool)
if [[ -n "${INSTALL:-}" ]]; then
  "${box[@]}" "$image" timeout 600 bash -c "$INSTALL" 2>&1 | tail -n 30
fi
code=0
"${box[@]}" --network none -v "$work/site:/site:ro" -v "$work/out:/out" "$image" \
  timeout 1200 bash -c "$RUN" > "$work/out/output.txt" 2>&1 || code=$?

# A link in the results could point at a file of the runner, and the upload would follow it.
find "$work/out" ! -type f ! -type d -delete
tail -n 60 "$work/out/output.txt"
echo "the tool ended with $code"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then echo "out=$work/out" >> "$GITHUB_OUTPUT"; else echo "results: $work/out"; fi
