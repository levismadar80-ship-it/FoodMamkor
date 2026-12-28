"""
Module:   email_colors
Purpose:  Every colour an email uses, in one place. Each is a design token of
          frontend/tailwind.tokens.json, except PAGE_BG and CARD_BG.
Touches:  nothing (constants).
Does NOT: set the tokens (docs/DESIGN.md does) or hold the site's own colours.
Related:  scripts/brand_colors.py (rewrites these when a token changes),
          scripts/checks/brand-colors-guard.sh (fails a colour written by hand
          anywhere else in backend/app), services/email_layout.py (the frame).
History:  MEH-4467 (creation, 28/12/2026: about 110 hand-written colours in 18
          files; Sapir asked for one source).
"""

BRAND = "#2e6853"
BRAND_LIGHT = "#eaf3de"
SURFACE = "#ffffff"
TEXT = "#1C1A17"
MUTED = "#4B4840"
SMALL_PRINT = "#545048"
CARD_BORDER = "#E5DFD3"
# The frame around an email has its own approved look; the site's background
# may change without it (ADR-050).
PAGE_BG = "#F5F0E8"
# The details card inside an email. No token has this shade.
CARD_BG = "#faf7f2"
