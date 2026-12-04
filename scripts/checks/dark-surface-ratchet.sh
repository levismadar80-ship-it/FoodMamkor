#!/usr/bin/env bash
#
# Module:   dark-surface-ratchet
# Purpose:  Fail a PR that adds a dark background (bg-green-700/800/900,
#           bg-primary-dark, bg-text, bg-black, gray-family 600+, or a dark
#           bg-[#hex]) to frontend/app or frontend/components without writing
#           it down. The site is light (#F5F0E8 / surface-card); a dark panel
#           on it is how the account sheet and the cookie banner drifted
#           (Sapir 04/12, MEH-4306 / MEH-4308).
# Touches:  nothing on a normal run. Writes scripts/checks/dark-surface-baseline.txt
#           only under --update-baseline.
# Does NOT: judge whether a listed dark surface is right — the footer, the
#           closing bands, toasts, tooltips, the lightbox and filled buttons are
#           dark on purpose and sit in the baseline. Hover / focus / responsive
#           variants and opacity under /60 (scrims, washes) are not surfaces and
#           are not scanned. bg-primary (the CTA colour) is out of scope; a
#           primary-coloured panel is the reviewer's call. Scanner:
#           scripts/checks/lib/dark_surfaces.py.
# Related:  scripts/checks/z-index-tokens.sh (ratchet shape), docs/DESIGN.md §Color.
# History:  MEH-4309 (creation).
#
# HOW TO PASS WITH A NEW DARK SURFACE
#   Prefer the light tokens (bg-surface-card, bg-background, bg-green-50). When
#   a dark one is really meant, run `bash scripts/checks/dark-surface-ratchet.sh
#   --update-baseline` and say why in the PR body. The baseline is a multiset
#   (`path:token`, one line per occurrence, no line numbers), so a second dark
#   panel in a file that already has one still reds.
#
# STALE LINES FAIL
#   A baseline line that no longer matches reds, like z-index-tokens.sh and
#   raw-color-tokens.sh: a removed surface left in the baseline is a free slot
#   for the next one. A PR that removes a dark surface runs --update-baseline.
#
# CONTROLS
#   --self-test runs the scanner on fixtures and on a real file (Footer.jsx
#   must yield bg-primary-dark), and the normal run fails if it scanned 0 files.
set -euo pipefail
cd "$(dirname "$0")/../.."
BASELINE=scripts/checks/dark-surface-baseline.txt
SCANNER=scripts/checks/lib/dark_surfaces.py

self_test() {
  python3 -I - "$SCANNER" <<'PY'
import importlib.util, sys
spec = importlib.util.spec_from_file_location("ds", sys.argv[1]); ds = importlib.util.module_from_spec(spec); spec.loader.exec_module(ds)
cases = [
  ('className="fixed rounded-xl bg-green-900 border p-4"', ["bg-green-900"]),   # the old account sheet
  ('className="fixed bg-primary-dark text-green-50"', ["bg-primary-dark"]),      # the old cookie banner
  ('className="bg-surface-card hover:bg-primary-dark"', []),                     # hover is not a surface
  ('className="md:bg-black lg:bg-text"', []),                                    # responsive variant
  ('className="fixed inset-0 bg-black/40"', []),                                 # scrim
  ('className="bg-black/95"', ["bg-black/95"]),                                  # opaque enough to be a surface
  ('className="bg-[#1f4a3a] p-2"', ["bg-[#1f4a3a]"]),                            # dark hex
  ('className="bg-[#D4C5A9]"', []),                                              # light hex
  ('// a bg-green-900 panel in a comment', []),                                  # prose
  ('className="bg-text/[0.07]"', []),                                            # tint
  ('className="bg-state-selected p-4"', ["bg-state-selected"]),                  # alias of primary-dark, from the palette
  ('className="bg-black/[1]"', ["bg-black/[1]"]),                                # bracket 1 = 100%
  ('className="bg-[#1f4a3a1a]"', []),                                            # hex with low alpha
  ('className="bg-surface-card" // was bg-black', []),                           # trailing comment
]
bad = 0
for src, want in cases:
  got = [t for _, t in ds.scan_text(src)]
  if got != want:
    bad += 1; print(f"self-test FAIL: {src!r} -> {got}, want {want}")
from pathlib import Path
real = [t for _, t in ds.scan_text(Path("frontend/components/Footer.jsx").read_text())]
if "bg-primary-dark" not in real:
  bad += 1; print("self-test FAIL: real anchor frontend/components/Footer.jsx yielded no bg-primary-dark — the scanner is blind")
print(f"dark-surface self-test: {len(cases) + 1 - bad}/{len(cases) + 1} passed")
sys.exit(1 if bad else 0)
PY
}

current() { python3 -I "$SCANNER" . | awk -F: '{print $1":"$3}' | LC_ALL=C sort; }

if [ "${1:-}" = "--self-test" ]; then self_test; exit $?; fi
if [ "${1:-}" = "--update-baseline" ]; then
  self_test >/dev/null || { self_test; echo "refusing to write the baseline: self-test failed"; exit 1; }
  current > "$BASELINE"; echo "wrote $BASELINE ($(wc -l < "$BASELINE") lines)"; exit 0; fi

self_test >/dev/null || { self_test; echo "dark-surface-ratchet: self-test failed — every result below is void"; exit 1; }

files=$(find frontend/app frontend/components -type f \( -name '*.js' -o -name '*.jsx' -o -name '*.ts' -o -name '*.tsx' \) | wc -l)
[ "$files" -gt 0 ] || { echo "dark-surface-ratchet: scanned 0 files — every result is void"; exit 1; }

cur=$(mktemp); base=$(mktemp); trap 'rm -f "$cur" "$base"' EXIT
current > "$cur"; LC_ALL=C sort "$BASELINE" > "$base"
new=$(LC_ALL=C comm -23 "$cur" "$base")
stale=$(LC_ALL=C comm -13 "$cur" "$base")

if [ -n "$stale" ]; then
  echo "dark-surface-ratchet: baseline lines that no longer match — a dark surface was removed; run --update-baseline:"
  printf '%s\n' "$stale" | sed 's/^/  /'
fi
if [ -n "$new" ]; then
  echo "dark-surface-ratchet: a dark background entered the light site without being written down:"
  while IFS= read -r line; do
    path=${line%%:*}; tok=${line#*:}
    have=$(grep -cxF -- "$line" "$cur" || true); allowed=$(grep -cxF -- "$line" "$base" || true)
    echo "  $path: $have × $tok, baseline allows $allowed"
    python3 -I "$SCANNER" . | grep -F -- "$path:" | grep -F -- ":$tok" | sed 's/^/    /' || true
  done <<< "$(printf '%s\n' "$new" | sort -u)"
  echo "Use a light token (bg-surface-card, bg-background, bg-green-50). If dark is really meant:"
  echo "  bash scripts/checks/dark-surface-ratchet.sh --update-baseline   and give the reason in the PR body."
  exit 1
fi
[ -z "$stale" ] || exit 1
echo "dark-surface-ratchet: OK — $(wc -l < "$cur") dark backgrounds, all in the baseline ($files files scanned)"
