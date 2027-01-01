#!/usr/bin/env bash
#
# Purpose:  Fail when a colour is written by hand in an email, or when a colour
#           of the emails, a static page, a manifest or a design document is not
#           the design token.
# Does NOT: read the site's own screens (raw-color-tokens.sh), or say whether a
#           token fits its place.
#
# 28/12/2026 (refs MEH-4467): the emails take their colours from one module, and
# scripts/brand_colors.py writes the copies in files that cannot import it. The
# site's own screens are not read here: raw-color-tokens.sh covers them.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
python3 scripts/brand_colors.py --check
