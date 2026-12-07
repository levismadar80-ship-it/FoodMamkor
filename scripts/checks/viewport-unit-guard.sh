#!/usr/bin/env bash
#
# viewport-unit-guard.sh — a screen-tall height uses svh, never vh (MEH-4059).
#
# WHY
#   On an iPhone, 100vh is the height with Safari's toolbar HIDDEN. While the
#   toolbar shows, a `min-h-screen` box (Tailwind 3: 100vh) is taller than the
#   screen, so its end sits under the toolbar. 100svh is the height with the
#   toolbar shown and never changes while the page scrolls; 100dvh follows the
#   toolbar live and resizes the box during a scroll, which is itself a jump.
#   Sources: web.dev/blog/viewport-units, ishadeed.com/article/new-viewport-units/.
#
# THE RULE
#   Under frontend/app and frontend/components: no `min-h-screen`, `h-screen`,
#   `max-h-screen` and no `100vh`. Use `min-h-svh` / `100svh` (or `dvh` where
#   a box must follow the toolbar on purpose). Lines that start a comment are
#   skipped; the middle line of a wrapped comment is not, so reword it. A line
#   marked `svh-fallback` is the @supports fallback for old browsers
#   (globals.css). Scope is the full-screen height only: a part of the screen
#   (`h-[85vh]`, `min-h-[40vh]`) is not checked.
#
# EXCEPTIONS (whole file)
#   frontend/app/[locale]/map/MapClient.jsx — its 100vh is on the desktop shell
#   only (`hidden lg:grid`), and the file is a central component; moving it is
#   its own change.
#
# Exit 1 on a hit, 0 otherwise.

set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

EXEMPT='^frontend/app/\[locale\]/map/MapClient\.jsx:'
PATTERN='(^|[^a-z-])(min-h|max-h|h)-screen([^a-z-]|$)|100vh'

hits=$(grep -rnE "$PATTERN" frontend/app frontend/components \
  --include='*.js' --include='*.jsx' --include='*.css' \
  | grep -vE "$EXEMPT" \
  | grep -v 'svh-fallback' \
  | grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*|\{/\*)' || true)

if [ -n "$hits" ]; then
  echo "viewport-unit-guard: a screen-tall height uses vh (taller than an iPhone screen while Safari's toolbar shows)."
  echo "Use min-h-svh / 100svh instead (MEH-4059):"
  echo "$hits"
  exit 1
fi
echo "viewport-unit-guard: ok"
