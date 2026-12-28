# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3457 PR)
"""
Module:   store_products
Purpose:  Turn what a business's own website says about its products into the
          menu reader's rows (MenuRow), so the owner checks them on the same
          review screen as a photographed menu (MEH-3430). Two sources: the
          schema.org products services/site_scan.py already read from the
          page, and, for a Shopify or WooCommerce store, that store's own
          public product list (Shopify `/products.json`, WooCommerce Store API
          `/wp-json/wc/store/v1/products`).
Touches:  the network through services/outside_fetch.py only (one request, to
          the same host the owner gave). No DB, no AI.
Does NOT: save anything (the owner publishes from the dashboard, after
          signing up); copy images (MEH-297 decision 3, text until MEH-1184);
          read any site other than the one given; call the AI reader on a
          page's text (that costs a paid call per anonymous scan; not in v1).
Related:  services/site_scan.py (SiteScan, `platform`) ·
          routers/signup_import.py · schemas/menu_import.py (MenuRow, MenuSize).
History:  MEH-3457 (creation, 21/12/2026: Sapir's «תעשה את 297 ו3457»).
"""

from __future__ import annotations

import json
import logging
import re
from collections.abc import Callable
from decimal import Decimal, InvalidOperation
from html import unescape
from typing import Any
from urllib.parse import urlsplit

from pydantic import ValidationError

from app.limits import (
    MAX_PRODUCTS,
    MAX_VARIANTS_PER_PRODUCT,
    PRODUCT_PRICE_MAX,
    PRODUCT_PRICE_MIN,
)
from app.schemas.menu_import import MenuRow, MenuSize
from app.services.outside_fetch import FetchRefused, Page, fetch_page
from app.services.site_scan import SiteScan

logger = logging.getLogger(__name__)

_DESC_CAP = 500
_NAME_CAP = 200
_TAG = re.compile(r"<[^<>]+>")
# Tags and spaces are cut after this many characters: enough for any real text
# around a 500-character description, and a bound on a hostile site's 5 MB string.
_RAW_CAP = 20_000
_SPACE = re.compile(r"\s+")
# «1,250», «1,200.00» (thousands) before «45.90» and «45,90» (a decimal comma).
_NUMBER = re.compile(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?(?!\d)|\d+(?:[.,]\d+)?")
# Shopify names a product's only variant this way; it is no size.
_DEFAULT_VARIANT = {"default title", "default", ""}
_STORE_PATHS = {
    "shopify": "/products.json?limit=250",
    "woocommerce": "/wp-json/wc/store/v1/products?per_page=100",
}


def _plain_text(value: Any, cap: int) -> str:
    if not isinstance(value, str):
        return ""
    return _SPACE.sub(" ", unescape(_TAG.sub(" ", value[:_RAW_CAP]))).strip()[:cap]


def _plain_number(text: str) -> str:
    if re.fullmatch(r"\d{1,3}(?:,\d{3})+(?:\.\d+)?", text):
        return text.replace(",", "")
    return text.replace(",", ".")


def _store_price(value: Any) -> Decimal | None:
    """A price in shekels, or None when it is no usable price (0, too big,
    not a number). «45 ILS», «45.90», 45 all read."""
    if isinstance(value, bool) or value is None:
        return None
    match = _NUMBER.search(str(value))
    if not match:
        return None
    try:
        price = Decimal(_plain_number(match.group(0)))
    except InvalidOperation:
        return None
    if not PRODUCT_PRICE_MIN <= price <= PRODUCT_PRICE_MAX:
        return None
    return price.quantize(Decimal("0.01"))


def _menu_row(
    name: str, description: str, price: Decimal | None, sizes: list[MenuSize]
) -> MenuRow:
    uncertain: list[Any] = [] if price is not None or sizes else ["price"]
    return MenuRow(
        name=name,
        description=description or None,
        price_min=price,
        uncertain=uncertain,
        variants=sizes if len(sizes) >= 2 else [],
    )


def page_rows(scan: SiteScan) -> list[MenuRow]:
    """The schema.org products site_scan read from the page itself. A «from»
    price («החל מ-250») is marked uncertain: the owner checks it."""
    rows: list[MenuRow] = []
    for item in scan.value("products") or []:
        name = _plain_text(item.get("name"), _NAME_CAP)
        if not name:
            continue
        price = _store_price(item.get("price"))
        row = _menu_row(name, "", price, [])
        if item.get("price_from") and price is not None:
            row.uncertain = ["price"]
        rows.append(row)
    return rows[:MAX_PRODUCTS]


def _store_sizes(pairs: list[tuple[str, Decimal | None]]) -> list[MenuSize]:
    sizes: list[MenuSize] = []
    seen: set[str] = set()
    for name, price in pairs:
        key = name.casefold()
        if key in _DEFAULT_VARIANT or key in seen:
            continue
        try:
            sizes.append(MenuSize(name=name, price=price))
        except ValidationError:
            continue
        seen.add(key)
        if len(sizes) >= MAX_VARIANTS_PER_PRODUCT:
            break
    return sizes


def _shopify_rows(data: Any) -> list[MenuRow]:
    products = data.get("products") if isinstance(data, dict) else None
    rows: list[MenuRow] = []
    for p in products if isinstance(products, list) else []:
        if not isinstance(p, dict):
            continue
        name = _plain_text(p.get("title"), _NAME_CAP)
        if not name:
            continue
        variants = [v for v in p.get("variants") or [] if isinstance(v, dict)]
        pairs = [
            (_plain_text(v.get("title"), 60), _store_price(v.get("price")))
            for v in variants
        ]
        prices = [price for _, price in pairs if price is not None]
        sizes = _store_sizes(pairs)
        rows.append(
            _menu_row(
                name,
                _plain_text(p.get("body_html"), _DESC_CAP),
                min(prices) if prices else None,
                sizes,
            )
        )
        if len(rows) >= MAX_PRODUCTS:
            break
    return rows


def _woo_price(prices: Any) -> Decimal | None:
    """The Store API gives minor units as a string («4590», minor unit 2)."""
    if not isinstance(prices, dict):
        return None
    try:
        minor = int(prices.get("currency_minor_unit", 2))
        raw = Decimal(str(prices.get("price", "")))
    except (InvalidOperation, ValueError, TypeError):
        return None
    return _store_price(raw / (Decimal(10) ** minor))


def _woo_rows(data: Any) -> list[MenuRow]:
    rows: list[MenuRow] = []
    for p in data if isinstance(data, list) else []:
        if not isinstance(p, dict):
            continue
        name = _plain_text(p.get("name"), _NAME_CAP)
        if not name:
            continue
        desc = _plain_text(
            p.get("short_description") or p.get("description"), _DESC_CAP
        )
        rows.append(_menu_row(name, desc, _woo_price(p.get("prices")), []))
        if len(rows) >= MAX_PRODUCTS:
            break
    return rows


_READERS: dict[str, Callable[[Any], list[MenuRow]]] = {
    "shopify": _shopify_rows,
    "woocommerce": _woo_rows,
}


def store_rows(
    scan: SiteScan, fetch: Callable[[str], Page] = fetch_page
) -> list[MenuRow]:
    """The store's own product list, when the page is a Shopify or
    WooCommerce store; [] otherwise or when the list cannot be read. Never
    raises for a site problem."""
    platform = scan.value("platform")
    path = _STORE_PATHS.get(platform or "")
    if not path:
        return []
    parts = urlsplit(scan.url)
    url = f"https://{parts.netloc}{path}"
    try:
        page = fetch(url)
        data = json.loads(page.body.decode("utf-8", errors="replace"))
        return _READERS[platform](data)
    except FetchRefused as exc:
        logger.info("store_products: %s list refused: %s", platform, exc.reason)
    except (ValueError, ValidationError):
        logger.info("store_products: %s list was not the expected JSON", platform)
    except Exception:  # noqa: BLE001 -- a site never crashes the signup
        logger.exception("store_products: unexpected error reading %s", url)
    return []


def products_for(
    scan: SiteScan, fetch: Callable[[str], Page] = fetch_page
) -> list[MenuRow]:
    """The longer of the two lists: a store's own list holds every product
    with its sizes; the page often marks up only a few."""
    from_page = page_rows(scan)
    from_store = store_rows(scan, fetch)
    return from_store if len(from_store) > len(from_page) else from_page
