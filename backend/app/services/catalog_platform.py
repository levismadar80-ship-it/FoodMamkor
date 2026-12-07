# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4415 PR)
"""
Module:   catalog_platform
Purpose:  Say, from a business's website link alone, which platform its
          catalog lives on (mypips, Wix, Shopify, yummi, its own site...) and
          which import path fits it. The first door of the catalog-sync
          pipeline (ADR-044 phase 1).
Touches:  nothing; a pure function.
Does NOT: fetch the site (fetching outside sites is phase 2: the worker, with
          an SSRF guard), parse HTML, or decide that two businesses are the
          same (services/business_identity.py does that).
Related:  services/business_identity.py:147 (`website_key`, `instagram_key`,
          `facebook_key`: the one URL normaliser, reused here) ·
          routers/admin_product_import.py (the admin route that shows it) ·
          docs/decisions/ADR-044-catalog-sync-open-api.md §5 (doors per lead type).
History:  MEH-4415 (creation, 08/12/2026). Platforms are the ones the lead
          census of 08/12 found: mypips 35, machine 12, yummi 11, marketeat 5,
          wa.me 7, Wix 4, WooCommerce 2, Rexail 1.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from app.services.business_identity import facebook_key, instagram_key, website_key

Platform = Literal[
    "mypips",
    "wix",
    "shopify",
    "woocommerce",
    "yummi",
    "machine",
    "marketeat",
    "rexail",
    "whatsapp",
    "instagram",
    "facebook",
    "own_site",
    "none",
]

# How the catalog can come in, per platform. Every path exists today or is a
# named phase of ADR-044; nothing here fetches.
#   existing_import  — the admin import of ready rows (MEH-2312, the
#                      «הוסף למהמקור» extension fills it from the store page)
#   store_api        — WooCommerce's public Store API, phase 2
#   shopify_feed     — the store's public product feed, phase 2 (unverified)
#   structured_data  — schema.org Product data on the business's own pages, phase 2
#   menu_photo       — the owner's menu photo/PDF → AI rows (MEH-3430), or a sheet
#   manual           — a listing or marketplace page; the owner types or uploads
ImportPath = Literal[
    "existing_import",
    "store_api",
    "shopify_feed",
    "structured_data",
    "menu_photo",
    "manual",
]

_IMPORT_PATH: dict[str, ImportPath] = {
    "mypips": "existing_import",
    "wix": "structured_data",
    "shopify": "shopify_feed",
    "woocommerce": "store_api",
    "yummi": "manual",
    "machine": "manual",
    "marketeat": "manual",
    "rexail": "manual",
    "whatsapp": "menu_photo",
    "instagram": "menu_photo",
    "facebook": "menu_photo",
    "own_site": "structured_data",
    "none": "menu_photo",
}

_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://")
# WooCommerce leaves its marks in the path; a bare custom domain proves nothing.
_PHONE_QUERY = re.compile(r"[?&]phone=([^&#]+)")
_MIN_PHONE_DIGITS = 9
_WOO_PATH = re.compile(r"(^|/)(wp-content|product-category)(/|$)|[?&]post_type=product")


@dataclass(frozen=True)
class PlatformGuess:
    platform: Platform
    # The business on that platform: host, or host/tenant. None when the link
    # names no single business (a platform's home page, an empty field).
    source_key: str | None
    import_path: ImportPath


def _guess(platform: Platform, source_key: str | None) -> PlatformGuess:
    if source_key is None:
        platform = "none"
    return PlatformGuess(platform, source_key, _IMPORT_PATH[platform])


def _host_and_rest(value: str) -> tuple[str, str]:
    """`https://www.Shop.co.il/a/b?x` → (`shop.co.il`, `a/b?x`)."""
    v = _SCHEME.sub("", value.strip().lower())
    host, _, rest = v.partition("/")
    return host.split(":", 1)[0].removeprefix("www."), rest


def _first_segments(rest: str, n: int) -> list[str]:
    path = rest.split("?", 1)[0].split("#", 1)[0]
    return [s for s in path.split("/") if s][:n]


def _tenant(host: str, rest: str, depth: int, prefix: str = "") -> str | None:
    """`host/<segment>` when the path names a business, else None."""
    seg = _first_segments(rest, depth)
    if len(seg) < depth or (prefix and seg[0] != prefix):
        return None
    return f"{host}/{'/'.join(seg)}"


def _whatsapp_key(host: str, rest: str) -> str | None:
    """`wa.me/972501234567` or `api.whatsapp.com/send?phone=972…` → `wa.me/<digits>`.

    A group invite (chat.whatsapp.com) names no business.
    """
    if host == "wa.me":
        seg = _first_segments(rest, 1)
        number = seg[0] if seg else ""
    elif host == "api.whatsapp.com":
        m = _PHONE_QUERY.search(rest)
        number = m.group(1) if m else ""
    else:
        return None
    digits = re.sub(r"\D", "", number)
    return f"wa.me/{digits}" if len(digits) >= _MIN_PHONE_DIGITS else None


def _subdomain_of(host: str, domain: str) -> bool:
    return host == domain or host.endswith("." + domain)


# Hosted platforms, checked in order: (does this host belong to it, platform,
# the business's key on it). A platform's own home page has no key → none.
_HOSTED: list[
    tuple[Callable[[str], bool], Platform, Callable[[str, str, str], str | None]]
] = [
    (
        lambda h: h in ("wa.me", "api.whatsapp.com", "chat.whatsapp.com"),
        "whatsapp",
        lambda h, r, v: _whatsapp_key(h, r),
    ),
    (
        lambda h: _subdomain_of(h, "instagram.com"),
        "instagram",
        # l.instagram.com is Instagram's link redirector, not a profile.
        lambda h, r, v: (
            f"instagram.com/{k}"
            if h != "l.instagram.com" and (k := instagram_key(v))
            else None
        ),
    ),
    (
        lambda h: _subdomain_of(h, "facebook.com") or h == "fb.com",
        "facebook",
        lambda h, r, v: f"facebook.com/{k}" if (k := facebook_key(v)) else None,
    ),
    (
        lambda h: h in ("mypips.app", "mypips.link"),
        "mypips",
        # business_identity's own key: mypips is a path-tenant host there.
        lambda h, r, v: website_key(v),
    ),
    # yummi pages are /c/<business>: the business is the SECOND segment.
    (lambda h: h == "yummi.co.il", "yummi", lambda h, r, v: _tenant(h, r, 2, "c")),
    (
        lambda h: h.endswith(".wixsite.com"),
        "wix",
        lambda h, r, v: _tenant(h, r, 1) or h,
    ),
    (lambda h: h.endswith(".myshopify.com"), "shopify", lambda h, r, v: h),
    (lambda h: _subdomain_of(h, "machine.co.il"), "machine", lambda h, r, v: h),
    (lambda h: _subdomain_of(h, "marketeat.co.il"), "marketeat", lambda h, r, v: h),
    (lambda h: _subdomain_of(h, "rexail.co.il"), "rexail", lambda h, r, v: h),
]


def detect_platform(url: str | None) -> PlatformGuess:
    """The platform of one website link, from the link alone.

    An empty link, or a platform's own home page (no business in the path), is
    `none`: there is nothing to import from.
    """
    value = (url or "").strip()
    # A bare `@handle` is an account name, not a link: nothing to read here.
    if not value or value.startswith("@"):
        return _guess("none", None)
    host, rest = _host_and_rest(value)
    for belongs, platform, key_of in _HOSTED:
        if belongs(host):
            return _guess(platform, key_of(host, rest, value))
    key = website_key(value)
    if key is None:
        # A shared host (a link page, YouTube, Wolt): no site of its own.
        return _guess("none", None)
    if _WOO_PATH.search(rest):
        return _guess("woocommerce", key)
    return _guess("own_site", key)
