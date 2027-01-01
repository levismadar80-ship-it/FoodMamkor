#!/usr/bin/env bash
#
# Purpose:  Fail when a test fixture gives a business gallery `images` as
#           objects; the API sends a list of URL strings (MEH-4854).
#
# gallery-fixture-shape-guard.sh — BLOCKING guard (MEH-4854).
#
# WHY THIS EXISTS
#   `images` on a business is `list[str]` (backend/app/schemas/producer_out.py,
#   `images: list[str]`). Nine E2E specs and four vitest files stubbed it as
#   `[{ id: 1, url: … }]`. The editor then rendered `<img src="[object Object]">`
#   and the browser asked `/producer/dashboard/[object%20Object]` for each
#   thumbnail (found in the trace of a frozen dashboard-edit test, 26/12/2026).
#   The specs passed while checking a gallery no real business can have, and
#   the photo-ranking code they cover never saw a URL.
#
# THE RULE
#   In frontend/e2e/**/*.{ts,tsx} and frontend/__tests__/**/*.{js,jsx}, a code line
#   with `images: [{`, `images: [...].map((…) => ({` or
#   `images: Array.from(…, (…) => ({` is a finding.
#   KNOWN LIMITS: a list built on another line (`images: GALLERY`), an object
#   on the line after `images: [`, and `testimonial_images` are not seen.
#
# ESCAPE HATCH
#   `guard-ok: <reason>` on the line or either adjacent line, for a fixture
#   that stands for something other than a business gallery, such as Next
#   metadata (`openGraph: { images: [{ url }] }`).
#
# USAGE
#   bash scripts/checks/gallery-fixture-shape-guard.sh             # exit 1 on a finding
#   bash scripts/checks/gallery-fixture-shape-guard.sh <dir>...    # scan other trees
#   bash scripts/checks/gallery-fixture-shape-guard.sh --self-test
#
set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1

# Second half: a list built by .map or Array.from whose arrow returns an object.
# It stops at the next key's colon, so another field on the same line is not read.
PATTERN='(^|[^_a-zA-Z])images["'"'"']?: *(\[ *\{|(\[|Array\.from)([^:]|: *(number|string|[0-9]))*=> *\(\{)'

suppressed() {
  local file="$1" line="$2" from to
  from=$(( line > 1 ? line - 1 : 1 ))
  to=$(( line + 1 ))
  grep -qE 'guard-ok: *[^ ]' < <(sed -n "${from},${to}p" "$file" 2>/dev/null)
}

scan() {
  local found=0 file line text
  while IFS=: read -r file line text; do
    [ -n "$file" ] || continue
    case "$(printf '%s' "$text" | sed -E 's/^[[:space:]]*//')" in
      //* | \** | /\**) continue ;;
    esac
    suppressed "$file" "$line" && continue
    echo "  $file:$line: ${text#"${text%%[![:space:]]*}"}"
    found=1
  done < <(grep -rnE --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' "$PATTERN" "$@" 2>/dev/null)
  return $found
}

self_test() {
  local tmp got
  tmp="$(mktemp -d)"
  cat > "$tmp/probe.spec.ts" <<'FIXTURE'
const A = { images: [{ id: 1, url: IMG }] };
const B = { images: [1, 2, 3].map((n) => ({ id: n, url: IMG(n) })) };
const C = { images: [IMG, IMG2] };
const D = { images: [1, 2].map((n) => IMG(n)) };
const E = { testimonial_images: [{ url: IMG }] };
// images: [{ id: 1 }] in a comment
// guard-ok: a list of uploads, not a gallery
const F = { images: [{ name: "a.jpg" }] };
const G = {images:[{url: IMG}]};
const H = { images: [1, 2].map((n: number) => ({ id: n })) };
const I = { images: [...Array(3)].map((_, i) => ({ id: i })) };
const J = { images: Array.from({ length: 3 }, (_, i) => ({ id: i })) };
const K = { "images": [{ url: IMG }] };
const L = { images: [1].map((n) => IMG(n)), products: [1].map((n) => ({ id: n })) };
FIXTURE
  got="$(scan "$tmp" | sed -E 's/^.*probe\.spec\.ts:([0-9]+):.*/\1/' | tr '\n' ' ')"
  rm -rf "$tmp"
  if [ "$got" != "1 2 9 10 11 12 13 " ]; then
    echo "gallery-fixture-shape-guard self-test FAILED: expected lines '1 2 9 10 11 12 13 ', got '$got'"
    return 1
  fi
  echo "gallery-fixture-shape-guard self-test OK (finds lines 1 2 9 10 11 12 13; skips strings, testimonial_images, comments, guard-ok)"
}

if [ "${1:-}" = "--self-test" ]; then
  self_test
  exit $?
fi

self_test >/dev/null || { self_test; exit 1; }

if [ "$#" -gt 0 ]; then DIRS=("$@"); else DIRS=(frontend/e2e frontend/__tests__); fi
for dir in "${DIRS[@]}"; do
  [ -d "$dir" ] || { echo "gallery-fixture-shape-guard: no directory $dir, nothing was checked"; exit 1; }
done
if ! out="$(scan "${DIRS[@]}")"; then
  echo "gallery-fixture-shape-guard: a business gallery is a list of URL strings (images: list[str]), not objects:"
  echo "$out"
  echo "Write images: [IMG, …]. A fixture that is not a gallery takes guard-ok: <reason>."
  exit 1
fi
echo "gallery-fixture-shape-guard OK"
