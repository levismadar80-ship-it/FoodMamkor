"""
The brand header (MEH-2834 PR 2) and the colours of every HTML email.

One function, one image: the horizontal Hebrew lockup served from the
frontend's public folder (frontend/public/email-logo.png, 272×68 for a
136×34 display). Since MEH-2875 (Sapir, option ב) it is mark + «מהמקור» with no
tagline, rendered from frontend/public/logo-horizontal-he-no-tagline.svg.

Dark mode (MEH-3916, Sapir 27/11): the PNG has NO background at all — only the
flower and the wordmark on transparent pixels. Gmail's dark mode recolours the
email's backgrounds but never an image, so the old opaque white PNG was a hard
white rectangle on the dark page (and a cream badge around it still read as a
box). The wordmark is the brand's mid green #5A8F73 (a petal colour), which
reads on the cream page and on Gmail's dark page; the old near-black #1C1A17
vanished on dark. Gmail ignores prefers-color-scheme, so one image must work
on both. The wordmark sits on the flower's vertical centre (Sapir asked for
it; text y=83 in the SVG). The image is 4:1, the lockup's own ratio, so emails
already sent with the old 120×30 box show it undistorted.
Every HTML template calls email_logo_html() at the top of its content;
tests/test_email_logo.py renders each template and also scans backend/app
for any `<html` template that does not call it, so a new HTML email without
the logo fails CI.

Image host (MEH-3583): ALWAYS the public production origin, never
settings.frontend_url. Staging (both staging.mehamakor.online and
staging.mehamakor.co.il) sits behind Vercel Deployment Protection, so
`/email-logo.png` there answers 302 → vercel.com/login and every mail client's
image proxy (Gmail, Apple Mail, Outlook) shows a broken image. Links in the
emails still follow frontend_url (a staging mail links to staging); only the
static image comes from production, the same rule MEH-3414 applies to WhatsApp.
The file has been on main since MEH-2834, so production serves it.
tests/test_email_logo.py renders every template with a staging frontend_url and
fails on an image that is not on this origin, not https, or not PNG/JPEG/GIF.
"""

from html import escape as html_escape

from app.data.site_languages import DEFAULT_LANGUAGE, LANGUAGES  # MEH-4467
from app.market import MARKET  # MEH-4443

# Every colour an email uses (MEH-4467). Each is a design token of
# frontend/tailwind.tokens.json, except PAGE_BG and CARD_BG: after a token
# change, scripts/brand_colors.py rewrites them, and brand-colors-guard.sh fails
# a colour written by hand anywhere else in backend/app.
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

# Public, unauthenticated, no redirect. Not an env var on purpose: every
# environment must load the image from the one host a mail client can reach.
EMAIL_ASSET_ORIGIN = f"https://{MARKET.site_domain}"
EMAIL_LOGO_PATH = "/email-logo.png"
EMAIL_LOGO_ALT = LANGUAGES[DEFAULT_LANGUAGE].brand
# frontend/public/email-logo.png is 272×68 → 136×34 on screen (MEH-3916: was
# 240×60 on opaque white; MEH-2875: 240×70 with the tagline line).
EMAIL_LOGO_WIDTH = 136
EMAIL_LOGO_HEIGHT = 34


def email_logo_url() -> str:
    return f"{EMAIL_ASSET_ORIGIN}{EMAIL_LOGO_PATH}"


def email_logo_html(lang: str = DEFAULT_LANGUAGE) -> str:
    """The <img> row content. RTL: `margin-left:auto` aligns it to the start (right)."""
    if lang != DEFAULT_LANGUAGE:  # the picture has the name in Hebrew
        return _written_logo_html(LANGUAGES[lang].brand)
    # height: Outlook desktop sizes images from the attribute, not CSS.
    # color/font on the img style the alt text when images are blocked, so the
    # fallback reads like the text wordmark it replaced in some templates.
    return (
        f'<img src="{html_escape(email_logo_url())}" width="{EMAIL_LOGO_WIDTH}" height="{EMAIL_LOGO_HEIGHT}" '
        f'alt="{EMAIL_LOGO_ALT}" style="display:block;border:0;margin:0 0 24px auto;'
        f'color:{BRAND};font-size:18px;font-weight:bold;font-family:Arial,Helvetica,sans-serif">'
    )


def _written_logo_html(brand: str) -> str:
    """The flower mark and the name as text, as the header of /en shows them:
    production serves no lockup in another language in a format a mail client
    draws, and a new language needs no image of its own. Sides are written for a
    right-to-left page, as everywhere in the frame; email_layout mirrors them."""
    size = EMAIL_LOGO_HEIGHT
    return (
        '<p style="margin:0 0 24px;">'
        f'<img src="{html_escape(email_icon_url())}" width="{size}" height="{size}" '
        'alt="·" style="display:inline-block;vertical-align:middle;border:0;'
        'border-radius:8px;margin:0 0 0 8px;">'
        '<span style="vertical-align:middle;color:#5A8F73;font-size:22px;'
        f'font-weight:bold;">{brand}</span></p>'
    )


# MEH-3594 (Sapir, 21/11): the team sign-off carries the flower mark beside
# it. The square app icon (frontend/public/icon-192.png), on the same public
# origin as the logo, shown at 22×22.
EMAIL_ICON_PATH = "/icon-192.png"
EMAIL_ICON_SIZE = 22


def email_icon_url() -> str:
    return f"{EMAIL_ASSET_ORIGIN}{EMAIL_ICON_PATH}"


def email_signoff_html(lang: str = DEFAULT_LANGUAGE) -> str:
    """«צוות מהמקור» with the flower mark before it (RTL: to its right).

    Inline content, so it sits inside whatever <p>/<td> the template already
    styles. alt="·" and not the name: the words beside it already say who
    signs, so a blocked image must not print «מהמקור» twice; every email
    <img> carries a non-empty alt (tests/test_email_logo.py), and the server
    sends no emoji (no-emoji-backend-guard.sh, MEH-3668)."""
    return (
        f'<img src="{html_escape(email_icon_url())}" width="{EMAIL_ICON_SIZE}" '
        f'height="{EMAIL_ICON_SIZE}" alt="·" style="display:inline-block;'
        'vertical-align:middle;border:0;border-radius:5px;margin:0 0 0 6px;">'
        f'<span style="vertical-align:middle;">{LANGUAGES[lang].team}</span>'
    )
