#!/usr/bin/env bash
#
# Module:   access-register-guard.sh
# Purpose:  Fail a PR that brings in a secret, a Worker, an Apps Script or a
#           vendor config file that docs/ACCESS.md does not record, so nothing
#           set up outside the code is created twice or forgotten.
# Touches:  nothing — reads .github/workflows, infra/, a list of vendor config
#           files and docs/ACCESS.md; prints to stdout.
# Does NOT: read GitHub, Cloudflare or any live settings page (no CI job can).
#           An app or account made by hand with no trace in the repo is found
#           only by the quarterly review in docs/ACCESS.md §6. Does not check
#           dates: «last checked» ages are a weekly warning
#           (scripts/health/access-staleness.sh), not a PR failure.
# Related:  docs/ACCESS.md §10 (what this enforces), docs/env-registry.toml and
#           tests/test_meh4234_env_registry.py (the same idea for env vars).
# History:  MEH-4234 follow-up, 20/12/2026 (Sapir chose «Fill it in and add a
#           CI check»).
#
# What must have an entry (the name in backticks, anywhere in ACCESS.md):
#   1. every `secrets.NAME` a workflow reads (GITHUB_TOKEN excepted: GitHub
#      makes it for each run);
#   2. every folder under infra/cloudflare/ (a Worker) and every
#      infra/apps-script/*.gs (a Google Apps Script);
#   3. every vendor config file in VENDOR_FILES that exists in the repo, by
#      the vendor's name (e.g. `.mergify.yml` needs a row naming Mergify).
#
# Usage:    access-register-guard.sh [repo-root]
# Exit:     0 all recorded · 1 something missing (each printed as file:line) ·
#           2 the probe found nothing to check (a dead probe must not pass).
set -uo pipefail

REPO_ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$REPO_ROOT" || exit 1
REG="docs/ACCESS.md"
[ -f "$REG" ] || { echo "$REG:1: ACCESS ERROR: register not found"; exit 2; }

# file → vendor name that must appear in the register.
VENDOR_FILES=(
  ".mergify.yml:Mergify"
  ".github/dependabot.yml:Dependabot"
  "vercel.json:Vercel"
  "frontend/vercel.json:Vercel"
  "railway.json:Railway"
  "backend/railway.json:Railway"
  "frontend/sentry.server.config.js:Sentry"
  "codecov.yml:Codecov"
  "renovate.json:Renovate"
  ".coderabbit.yaml:CodeRabbit"
)

missing=0; checked=0
need() {  # need <token> <file> <line> <what>
  checked=$((checked+1))
  if ! grep -qF -- "$1" "$REG"; then
    echo "$2:$3: ACCESS MISSING: $4 has no entry in $REG (add a row with $1)"
    missing=$((missing+1))
  fi
}

# 1. workflow secrets
while IFS=: read -r file line name; do
  [ "$name" = "GITHUB_TOKEN" ] && continue
  need "\`$name\`" "$file" "$line" "secret $name"
done < <(grep -rnoE 'secrets\.[A-Z][A-Z0-9_]*' .github/workflows 2>/dev/null \
          | sed -E 's/secrets\.//' | sort -t: -k3,3 -u)

# 2. Workers and Apps Scripts
for d in infra/cloudflare/*/; do
  [ -d "$d" ] || continue
  n=$(basename "$d")
  need "\`$n\`" "${d}README.md" 1 "Cloudflare Worker $n"
done
for f in infra/apps-script/*.gs; do
  [ -f "$f" ] || continue
  n=$(basename "$f")
  need "\`$n\`" "$f" 1 "Apps Script $n"
done

# 3. vendor config files
for pair in "${VENDOR_FILES[@]}"; do
  f="${pair%%:*}"; vendor="${pair#*:}"
  [ -f "$f" ] || continue
  need "$vendor" "$f" 1 "$vendor (config file $f)"
done

if [ "$checked" -eq 0 ]; then
  echo "$REG:1: ACCESS ERROR: found no workflow secret, Worker, script or vendor file to check — every result of this run is void"
  exit 2
fi
echo "access-register: $checked items checked against $REG, $missing missing"
[ "$missing" -eq 0 ]
