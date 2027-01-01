#!/usr/bin/env bash
#
# Module:   private-docs-guard.sh
# Purpose:  Fail when a legal or compliance paper comes back into this public
#           repo, or when docs/ACCESS.md gains an ID, an email address or a sum
#           of money. Those live in a private Drive folder (docs/legal/README.md).
# Touches:  nothing: reads `git ls-files` and docs/ACCESS.md; one mktemp file.
# Does NOT: recognise a legal paper saved under another folder, read old commits,
#           or judge prose in ACCESS.md. The reviewer does that.
# Related:  docs/legal/README.md, docs/ACCESS.md, .gitignore (the first layer:
#           `git add` skips the folders; this guard catches a forced add).
# History:  Sapir 29/12/2026 asked that the papers never come back (MEH-4467).
#
#   bash scripts/checks/private-docs-guard.sh [repo-root]

set -uo pipefail
ROOT="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
cd "$ROOT" || exit 1
REG=docs/ACCESS.md

# folder_hits — tracked paths on stdin that belong in Drive, as file:1: message.
folder_hits() {
  grep -iE '^docs/(legal|compliance)/' | grep -vxF 'docs/legal/README.md' \
    | sed 's|$|:1: PRIVATE DOC: legal and compliance papers live in the private Drive folder, not here (docs/legal/README.md)|'
}

# register_hits <file> — lines with a long ID, an email address or a sum of money.
# A letter before the digits is a public code (Wikidata Q142448483), not an ID.
register_hits() {
  grep -nE '(^|[^0-9A-Za-z])[0-9]{9,}|[A-Za-z0-9._+-]+@[A-Za-z0-9-]+\.[A-Za-z]|[$₪] ?[0-9]|[0-9] ?₪' "$1" \
    | cut -d: -f1 | sed "s|.*|$REG:&: PRIVATE DETAIL: an ID, an email address or a sum. Names and dates only here; the detail goes in the Drive copy|"
}

# Self-test: a pattern that stopped matching must be red, not quietly green.
t="$(mktemp)"; trap 'unlink "$t"' EXIT
printf '%s\n' '| App | 1234567890123 |' '| Mail | someone@example.com |' '| Credit | $100 |' '| ok | 2027-05-05 | Q142448483 |' > "$t"
bad="$(printf '%s\n' docs/legal/README.md docs/legal/x.md docs/Compliance/y.pdf docs/MAP.md | folder_hits | wc -l)"
if [ "$bad" -ne 2 ] || [ "$(register_hits "$t" | wc -l)" -ne 3 ]; then
  echo "scripts/checks/private-docs-guard.sh:1: self-test failed, so a clean result would mean nothing"
  exit 1
fi

files="$(git -c core.quotepath=off ls-files)"
if [ -z "$files" ] || [ ! -r "$REG" ]; then
  echo "$REG:1: private-docs-guard could not read the file list or the register"
  exit 1
fi
hits="$(folder_hits <<<"$files"; register_hits "$REG")"
if [ -n "$hits" ]; then
  printf '%s\n' "$hits"
  exit 1
fi
echo "private-docs-guard: OK — no legal or compliance paper is tracked, and $REG holds names and dates only."
