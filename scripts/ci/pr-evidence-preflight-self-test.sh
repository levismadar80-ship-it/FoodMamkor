#!/usr/bin/env bash
# Exercise the local preflight and the real PR evidence guards in a throwaway Git repo.
set -euo pipefail
source_root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
fixture="$tmp/fixture"
mkdir -p "$fixture/scripts/ci" "$fixture/scripts/checks/lib" "$fixture/frontend/components" "$fixture/frontend/messages" "$fixture/.github/workflows" "$tmp/bin"
cp -- "$source_root/scripts/ci/pr-evidence-preflight.sh" "$fixture/scripts/ci/"
for guard in pr-evidence linear-close-line big-sites real-data business-types three-screens hebrew-copy-skills; do
  cp -- "$source_root/scripts/checks/$guard-guard.sh" "$fixture/scripts/checks/"
done
cp -- "$source_root/scripts/checks/lib/"{merge-queue-batch,exact-pr-diff}.sh "$fixture/scripts/checks/lib/"
cd -- "$fixture"
# The real business-types guard self-tests against this tracked component path.
mkdir -p 'frontend/app/[locale]/producer/dashboard/edit/cards'
printf 'export default function FixtureAnchor() { return null }\n' >'frontend/app/[locale]/producer/dashboard/edit/cards/OffersCard.jsx'
git init -q
git config core.autocrlf false
git config user.name "Preflight fixture"
git config user.email fixture@example.test
git config commit.gpgsign false
git config core.hooksPath /dev/null
printf '{}\n' >frontend/messages/he.json
printf 'name: unrelated\n' >.github/workflows/untouched.yml
git add .
git commit -qm base
base=$(git rev-parse HEAD)
printf 'export default function Fixture() { return null }\n' >frontend/components/Fixture.jsx
printf '{"fixture": "דוגמה"}\n' >frontend/messages/he.json
git add .
git commit -qm feature

: >"$tmp/empty.md"
cat >"$tmp/complete.md" <<'BODY'
Reviewer: independent fixture reviewer, evidence assertions passed
Self-check: fixture assertions passed
Screenshots: https://example.test/fixture
Copy approved: fixture-only test of required field
Skills: hebrew-content-writer clarify
Cold read: fixture reviewer described the full test screen
Big sites: n/a — local fixture, not product behavior
Real data: n/a — local fixture, not a user-facing release
Business types: n/a — local fixture, no business behavior
BODY
cat >"$tmp/bin/actionlint" <<'MOCK'
#!/usr/bin/env bash
printf '%s\n' "$@" >>"$ACTIONLINT_CALL"
exit "${ACTIONLINT_RC:-0}"
MOCK
chmod +x "$tmp/bin/actionlint"
export ACTIONLINT_CALL="$tmp/calls"
export PATH="$tmp/bin:$PATH"

expect() {
  local want=$1 have=0
  shift
  bash scripts/ci/pr-evidence-preflight.sh "$@" >"$tmp/log" 2>&1 || have=$?
  if [[ "$want" -ne "$have" ]]; then
    printf 'expected status %s, got %s\n' "$want" "$have" >&2
    cat "$tmp/log" >&2
    exit 1
  fi
}
expect 2 "$tmp/complete.md"
expect 2 "$tmp/complete.md" no-such-base
# Emulate a Windows console even on Linux. The guard must still see Hebrew.
PYTHONIOENCODING=cp1252 expect 1 "$tmp/empty.md" "$base"
grep -q 'Copy approved:' "$tmp/log" || { cat "$tmp/log" >&2; exit 1; }
grep -q 'Screenshots:' "$tmp/log"
grep -v '^Cold read:' "$tmp/complete.md" >"$tmp/missing-cold.md"
expect 1 "$tmp/missing-cold.md" "$base"
grep -q 'Cold read:' "$tmp/log"
expect 0 "$tmp/complete.md" "$base"
[[ ! -e "$ACTIONLINT_CALL" ]]

# The real guard must catch references even in prose, before CI spends a slot.
cp "$tmp/complete.md" "$tmp/partial.md"
printf '\nStaging only. Refs MEH-4226.\n' >>"$tmp/partial.md"
expect 1 "$tmp/partial.md" "$base"
grep -q 'linear-close-line-guard: FAIL' "$tmp/log"
printf 'Remaining: exercise the other integration.\n' >>"$tmp/partial.md"
expect 0 "$tmp/partial.md" "$base"

printf 'name: fixture\non: [push]\njobs: {}\n' >".github/workflows/fixture space.yaml"
git add .
git commit -qm workflow
expect 0 "$tmp/complete.md" "$base"
printf '.github/workflows/fixture space.yaml\n' >"$tmp/expected"
cmp "$ACTIONLINT_CALL" "$tmp/expected"
ACTIONLINT_RC=1 expect 1 "$tmp/complete.md" "$base"
git rm -q .github/workflows/untouched.yml
git commit -qm delete-workflow
: >"$ACTIONLINT_CALL"
expect 0 "$tmp/complete.md" "$base"
cmp "$ACTIONLINT_CALL" "$tmp/expected"
printf 'uncommitted change\n' >>frontend/components/Fixture.jsx
expect 2 "$tmp/complete.md" "$base"
echo "PR evidence preflight self-test passed"
