#!/usr/bin/env bash
#
# Module:   kept-page-motion-guard.sh
# Purpose:  FAIL when product code gives a framer-motion element a hidden
#           starting pose (`initial={{…}}`, `initial="name"`) or `whileInView`.
#           Pages stay alive while another page is open (Next
#           `cacheComponents`, React Activity, MEH-3987), and framer puts an
#           element back in its `initial` pose every time its effects run
#           again (motion-dom VisualElement.mount: "reset motion values to
#           their initial state"). On Back every such block went to opacity 0
#           and slid in again. The entry reveal is components/FadeInSection.jsx
#           (two CSS classes); `initial={false}` has no pose to go back to and
#           is allowed.
# Touches:  nothing — reads frontend/app and frontend/components, writes stdout.
# Does NOT: see a pose passed through a variable or a spread (`{...pose}`),
#           or any other library that resets itself when effects re-run (the
#           react-leaflet maps are held by components/RemountWhenShown.jsx).
#           What the page does on Back is tested for real by
#           frontend/e2e/flows/58-back-keeps-the-list.spec.ts.
# Related:  .claude/rules/frontend.md, components/FadeInSection.jsx.
# History:  MEH-3987 (creation, Sapir 30/11: a check so a new component cannot
#           bring the jump back).
#
# Escape hatch, on the same line or the line above: `guard-ok: <reason>`
# (for an element that lives in the layout, outside every kept page).
# Override for the self-test: KEPT_PAGE_MOTION_ROOTS (space-separated dirs).

set -uo pipefail

roots() { printf '%s\n' ${KEPT_PAGE_MOTION_ROOTS:-frontend/app frontend/components}; }

# scan — prints "file:line: text" for every finding; returns 1 when any.
scan() {
  local found=0 f
  while IFS= read -r f; do
    grep -q "framer-motion" "$f" 2>/dev/null || continue
    awk -v file="$f" '
      { line[NR] = $0 }
      END {
        bad = 0
        for (i = 1; i <= NR; i++) {
          t = line[i]
          if (t ~ /^[[:space:]]*(\/\/|\*|\/\*|\{\/\*)/) continue
          hit = 0
          if (t ~ /whileInView[[:space:]]*=/) hit = 1
          if (t ~ /(^|[[:space:]])initial[[:space:]]*=[[:space:]]*(\{\{|"|\x27|\{[[:space:]]*[A-Za-z_(])/ && t !~ /initial[[:space:]]*=[[:space:]]*\{[[:space:]]*false[[:space:]]*\}/) hit = 1
          if (!hit) continue
          if (t ~ /guard-ok:[[:space:]]*[^[:space:]]/ || (i > 1 && line[i-1] ~ /guard-ok:[[:space:]]*[^[:space:]]/)) continue
          printf "%s:%d: %s\n", file, i, t
          bad = 1
        }
        exit bad
      }' "$f" || found=1
  done < <(roots | while IFS= read -r r; do
             [ -d "$r" ] && find "$r" -type f \( -name '*.js' -o -name '*.jsx' -o -name '*.ts' -o -name '*.tsx' \) \
               ! -path '*/__tests__/*' ! -name '*.test.*' ! -name '*.spec.*'
           done | sort)
  return "$found"
}

self_test() {
  local status=0 cases=0 tmp; tmp="$(mktemp -d)"
  run_case() {
    local name="$1" expect="$2" body="$3" got
    cases=$(( cases + 1 ))
    rm -rf "$tmp/c"; mkdir -p "$tmp/c"; printf '%s\n' "$body" > "$tmp/c/A.jsx"
    if KEPT_PAGE_MOTION_ROOTS="$tmp/c" scan >/dev/null 2>&1; then got=CLEAN; else got=FAIL; fi
    if [ "$got" = "$expect" ]; then echo "  [ok] $name → $got"
    else echo "  [XX] $name → $got, expected $expect"; status=1; fi
  }
  local imp='import { motion } from "framer-motion";'
  echo "kept-page-motion-guard --self-test"
  run_case "hidden pose object"        FAIL  "$imp"$'\n<motion.div\n  initial={{ opacity: 0, y: 40 }}\n/>'
  run_case "variant name"              FAIL  "$imp"$'\n<motion.div initial="hidden" />'
  run_case "conditional pose"          FAIL  "$imp"$'\n<motion.div initial={skip ? false : { y: 4 }} />'
  run_case "whileInView alone"         FAIL  "$imp"$'\n<motion.div whileInView={{ opacity: 1 }} />'
  run_case "initial false"             CLEAN "$imp"$'\n<motion.div initial={false} animate={{ x: 1 }} />'
  run_case "escape hatch, line above"  CLEAN "$imp"$'\n// guard-ok: lives in the layout\n<motion.div initial={{ y: 4 }} />'
  run_case "empty escape hatch"        FAIL  "$imp"$'\n// guard-ok:\n<motion.div initial={{ y: 4 }} />'
  run_case "a comment about it"        CLEAN "$imp"$'\n// initial={{ y: 4 }} was here'
  run_case "a form prop, no framer"    CLEAN $'<Form initial={toEditForm(loc)} />'
  # Anchored to real repo files (a missing anchor fails loudly).
  for anchor in frontend/components/BottomNav.jsx frontend/components/FadeInSection.jsx; do
    cases=$(( cases + 1 ))
    if [ ! -r "$anchor" ]; then echo "  [XX] anchor $anchor is gone"; status=1; continue; fi
    rm -rf "$tmp/c"; mkdir -p "$tmp/c"; cp "$anchor" "$tmp/c/"
    if KEPT_PAGE_MOTION_ROOTS="$tmp/c" scan >/dev/null 2>&1; then echo "  [ok] real $anchor → CLEAN"
    else echo "  [XX] real $anchor → FAIL, expected CLEAN"; status=1; fi
  done
  rm -rf "$tmp"
  echo "  ran $cases cases"
  return "$status"
}

main() {
  local log; log="$(mktemp)"
  self_test >"$log" 2>&1 || { cat "$log"; rm -f "$log"; echo "kept-page-motion-guard: SELF-TEST FAILED — the guard itself is broken."; exit 1; }
  if [ "${1:-}" = "--self-test" ]; then cat "$log"; rm -f "$log"; exit 0; fi
  rm -f "$log"
  local out
  if out="$(scan)"; then
    echo "kept-page-motion-guard: OK — no framer-motion element starts from a hidden pose."
    exit 0
  fi
  printf '%s\n' "$out"
  echo "::error::kept-page-motion-guard: a framer-motion element with a starting pose or whileInView replays its entrance every time a kept page is shown again (Back). Use components/FadeInSection.jsx for an entry reveal, or initial={false}. An element in the layout takes 'guard-ok: <reason>' (MEH-3987)."
  exit 1
}

main "$@"
