#!/usr/bin/env bash
#
# listen.sh: what a blind visitor hears on a page, from a real screen reader.
#
#   bash scripts/qa/screen-reader/listen.sh <url> [headings, default 8] [tabs, default 15]
#
# Opens the page in Chromium with Orca (the screen reader of Linux, LGPL) in a
# container, goes over the headings with H and the controls with Tab, and
# prints every phrase Orca said, in order. About 40 s after the first build.
#
# Why (Sapir 25/12/2026, MEH-4467): axe checks that a button HAS a name. It
# cannot hear that twelve buttons in a row all say «שמירה», that a card is read
# twice, or that focus jumps. This prints it, in Hebrew, to be read.
#
# It is not VoiceOver or TalkBack, which most of our visitors would use: the
# names, roles and order come from the same page, the wording around them
# differs. Guidepup (MIT), the library that drives VoiceOver and Orca, was tried
# first: its Orca build runs only on a Linux 7 kernel, and VoiceOver needs a Mac.
# Orca's own log gives the same phrases with nothing between.
#
# Public pages only: it signs in nowhere. Needs Docker and Playwright's Chromium.
# Exit: 0 printed, 1 the page was not read, 2 bad arguments or a missing tool.
set -uo pipefail

url="${1:-}"; headings="${2:-8}"; tabs="${3:-15}"
if [[ ! "$url" =~ ^https?:// || ! "$headings$tabs" =~ ^[0-9]+$ ]]; then
  echo "usage: listen.sh <url> [headings] [tabs]" >&2; exit 2
fi
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
command -v docker > /dev/null || { echo "Docker is not here" >&2; exit 2; }
browsers="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}"
browser="$(find "$browsers" -maxdepth 3 -path '*/chromium-*/chrome-linux*/chrome' 2> /dev/null | sort -V | tail -1)"
[[ -n "$browser" ]] || { echo "no Playwright Chromium under $browsers" >&2; exit 2; }

docker build -q --network host -t mehamakor-screen-reader "$here" > /dev/null || exit 2
mounts=(-v "$browsers:$browsers:ro")
# A machine behind a proxy keeps the proxy's certificate in this store. A copy,
# because the browser opens it for writing.
if [[ -d "$HOME/.local/share/pki" ]]; then
  store="$(mktemp -d)"; cp -r "$HOME/.local/share/pki/." "$store"
  mounts+=(-v "$store:/root/.local/share/pki")
fi
said="$(docker run --rm --network host --shm-size 1g "${mounts[@]}" \
  -e URL="$url" -e BROWSER="$browser" -e HEADINGS="$headings" -e TABS="$tabs" \
  -e HTTPS_PROXY="${HTTPS_PROXY:-}" mehamakor-screen-reader 2> /dev/null)"
echo "$said"
if ! grep -q '^Page has' <<< "$said"; then
  echo "NOT READ: Orca never said the page had loaded" >&2; exit 1
fi
