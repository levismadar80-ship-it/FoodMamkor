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
#           (scripts/checks/access-staleness.sh), never a PR failure.
# Related:  docs/ACCESS.md §10 (what this enforces), docs/env-registry.toml and
#           tests/test_meh4234_env_registry.py (the same idea for env vars).
# History:  MEH-4234 follow-up, 20/12/2026 (Sapir chose «Fill it in and add a
#           CI check»). MEH-4821: variables, Worker and Apps Script names per
#           consumer, stale §4 rows, a self-test on every run.
#
# What must have an entry (the name in backticks, in a table row of ACCESS.md;
# a mention in prose does not count):
#   1. every `secrets.NAME` / `secrets['NAME']` a workflow or a local action
#      under .github/actions reads (GITHUB_TOKEN excepted: GitHub makes it
#      for each run);
#   2. every folder under infra/cloudflare/ (a Worker) and every
#      infra/apps-script/*.gs (a Google Apps Script);
#   3. every vendor config file in VENDOR_FILES that exists in the repo, by
#      its path in backticks (e.g. a row naming `.mergify.yml`).
#   4. every `vars.NAME` a workflow reads (a repository variable, MEH-4821);
#   5. every secret or binding a Worker reads (`env.NAME`, minus the plain
#      "vars" of its wrangler file) and every Script property an Apps Script
#      reads (`getProperty('NAME')`), in a row that also names that Worker or
#      script: the name is recorded for the one that reads it (MEH-4821);
#   6. the other way: a name in the §4 «Secret» table that no workflow reads
#      fails as STALE, so the table stays what the code uses (MEH-4821).
#
# Usage:    access-register-guard.sh [repo-root | --self-test]
# Exit:     0 all recorded · 1 something missing (each printed as file:line) ·
#           2 the probe found nothing to check (a dead probe must not pass).
set -uo pipefail

# --self-test: a planted repo with one of each kind missing and one stale row
# must go red with each named, and the same repo recorded must go green.
if [ "${1:-}" = "--self-test" ]; then
  me="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/$(basename "${BASH_SOURCE[0]}")"
  t=$(mktemp -d); trap 'rm -r "$t"' EXIT
  mkdir -p "$t/.github/workflows" "$t/infra/cloudflare/w1" "$t/infra/apps-script" "$t/docs"
  printf 'x: ${{ secrets.SEC_A }} ${{ vars.VAR_B }}\n' > "$t/.github/workflows/a.yml"
  printf '{ "name": "w1", "vars": { "PLAIN": "x" } }\n' > "$t/infra/cloudflare/w1/wrangler.jsonc"
  printf 'x = env.BIND_C; y = env.PLAIN;\n' > "$t/infra/cloudflare/w1/worker.js"
  printf "p.getProperty('PROP_D')\n" > "$t/infra/apps-script/s1.gs"
  head='## 4. Secrets\n\n| Secret | Used for | Rotated |\n|---|---|---|\n| `SEC_A` | a | — |\n'
  printf "$head"'| `SEC_GONE` | z | — |\n\n| Other | x |\n|---|---|\n| `w1` | `PROP_D` |\n| `s1.gs` | `BIND_C` |\n\n## 5. x\n' > "$t/docs/ACCESS.md"
  out=$(bash "$me" "$t"); rc=$?
  for want in "variable VAR_B" "BIND_C of w1" "PROP_D of s1.gs" "STALE: secret SEC_GONE"; do
    grep -qF "$want" <<< "$out" || { echo "self-test FAIL: no '$want' in:"; echo "$out"; exit 1; }
  done
  [ "$rc" -eq 1 ] || { echo "self-test FAIL: exit $rc on a planted miss"; exit 1; }
  printf "$head"'\n| Other | x |\n|---|---|\n| `w1` | `BIND_C` |\n| `s1.gs` | `PROP_D` |\n| x | `VAR_B` |\n\n## 5. x\n' > "$t/docs/ACCESS.md"
  bash "$me" "$t" > /dev/null || { echo "self-test FAIL: a recorded repo went red"; bash "$me" "$t"; exit 1; }
  echo "access-register-guard self-test PASS"
  exit 0
fi

# A plain run proves first that the scan still sees each kind (a dead probe must not pass).
if [ -z "${1:-}" ]; then
  st=$(bash "${BASH_SOURCE[0]}" --self-test 2>&1) || { echo "$st"; exit 2; }
fi

REPO_ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$REPO_ROOT" || exit 1
REG="docs/ACCESS.md"
[ -f "$REG" ] || { echo "$REG:1: ACCESS ERROR: register not found"; exit 2; }
# Only table rows count, so a name mentioned in a note is not "recorded".
ROWS=$(grep '^|' "$REG")

# file:vendor. The file path, in backticks, must appear in a table row; the
# vendor name is only for the message.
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
  if ! grep -qF -- "$1" <<< "$ROWS"; then
    echo "$2:$3: ACCESS MISSING: $4 has no entry in $REG (add a row with $1)"
    missing=$((missing+1))
  fi
}

# 1. workflow secrets
secrets_seen=0
while IFS=: read -r file line name; do
  secrets_seen=$((secrets_seen+1))
  [ "$name" = "GITHUB_TOKEN" ] && continue
  need "\`$name\`" "$file" "$line" "secret $name"
done < <(grep -rnoE "secrets(\.[A-Za-z_][A-Za-z0-9_]*|\[['\"][A-Za-z_][A-Za-z0-9_]*['\"]\])" \
            .github/workflows .github/actions 2>/dev/null \
          | sed -E "s/secrets(\.|\[['\"])//; s/['\"]\]$//" | grep -v ':inherit$' | sort -t: -k3,3 -u)
# Control: the workflows read secrets today, so a scan that sees none is dead.
if [ "$secrets_seen" -eq 0 ]; then
  echo ".github/workflows:1: ACCESS ERROR: the secret scan found no secrets.X in any workflow — the scan is dead, every result of this run is void"
  exit 2
fi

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
  need "\`$f\`" "$f" 1 "$vendor (config file $f)"
done

# need_row <token1> <token2> <file> <line> <what>: one table row names both,
# so a name is recorded for the thing that reads it (MEH-4821: LINEAR_API_KEY
# passed for the Apps Script only because a workflow row named it).
need_row() {
  checked=$((checked+1))
  if ! grep -F -- "$1" <<< "$ROWS" | grep -qF -- "$2"; then
    echo "$3:$4: ACCESS MISSING: $5 has no entry in $REG (a table row that names both $1 and $2)"
    missing=$((missing+1))
  fi
}

# 4. repository variables (vars.NAME): settings someone set by hand, like a secret
while IFS=: read -r file line name; do
  need "\`$name\`" "$file" "$line" "GitHub variable $name"
done < <(grep -rnoE "vars\.[A-Za-z_][A-Za-z0-9_]*" .github/workflows .github/actions 2>/dev/null \
          | sed -E 's/vars\.//' | sort -t: -k3,3 -u)

# 5. what a Worker or an Apps Script reads from its own platform: a Worker's
# secrets and bindings (env.NAME, minus the plain "vars" its wrangler file
# writes in the repo) and an Apps Script's Script properties.
while IFS=: read -r file line consumer name; do
  need_row "\`$consumer\`" "\`$name\`" "$file" "$line" "$name of $consumer"
done < <(python3 - <<'PY'
import json, pathlib, re
for d in sorted(pathlib.Path("infra/cloudflare").glob("*/")):
    plain = set()
    for cfg in d.glob("wrangler.json*"):
        text = "\n".join(l for l in cfg.read_text(encoding="utf-8").splitlines() if not l.lstrip().startswith("//"))
        plain |= set(json.loads(text).get("vars", {}))
    seen = set()
    for js in sorted(d.glob("*.js")):
        for n, line in enumerate(js.read_text(encoding="utf-8").splitlines(), 1):
            for name in re.findall(r"\benv\.([A-Z][A-Z0-9_]*)", line):
                if name not in plain and name not in seen:
                    seen.add(name)
                    print(f"{js}:{n}:{d.name}:{name}")
for gs in sorted(pathlib.Path("infra/apps-script").glob("*.gs")):
    seen = set()
    for n, line in enumerate(gs.read_text(encoding="utf-8").splitlines(), 1):
        for name in re.findall(r"getProperty\(\s*['\"]([A-Za-z_][A-Za-z0-9_]*)['\"]", line):
            if name not in seen:
                seen.add(name)
                print(f"{gs}:{n}:{gs.name}:{name}")
PY
)

# 6. the other way: a §4 row names a secret that no workflow reads any more.
# A struck-out row (~~NAME~~) is the record of a deleted one and stays.
stale=0
while IFS=: read -r line name; do
  checked=$((checked+1))
  if ! grep -rqE "secrets(\.$name\b|\[['\"]$name['\"]\])" .github/workflows .github/actions 2>/dev/null; then
    echo "$REG:$line: ACCESS STALE: secret $name has a row in §4 and no workflow reads it (strike it out, ~~\`$name\`~~, with the date it was deleted)"
    stale=$((stale+1))
  fi
done < <(awk '/^## 4\./{on=1; next} /^## /{on=0} /^\| Secret \|/{tab=1} /^$/{tab=0}
               on && tab && /^\| `/ {split($0, c, "|"); n=split(c[2], t, "`"); for (i=2; i<=n; i+=2) print NR ":" t[i]}' "$REG")
missing=$((missing+stale))

if [ "$checked" -eq 0 ]; then
  echo "$REG:1: ACCESS ERROR: found no workflow secret, Worker, script or vendor file to check — every result of this run is void"
  exit 2
fi
echo "access-register: $checked items checked against $REG, $missing missing"
[ "$missing" -eq 0 ]
