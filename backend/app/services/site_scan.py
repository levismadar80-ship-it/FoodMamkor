# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   site_scan
Purpose:  Read a business's own website and say what it states about the
          business: name, phone, email, address and city, opening hours,
          description, products, and its Instagram / Facebook / WhatsApp
          links. Each field says where on the page it was found, so a screen
          can ask the owner «מצאנו X, לאשר?».
Touches:  the network, through services/outside_fetch.py only (one page: the
          address given). No DB, no AI, nothing stored.
Does NOT: save anything or decide a value is right (the owner approves, MEH-297
          decision 1); read Instagram or Facebook (they block data-centre IPs,
          MEH-1173 — the «הוסף למהמקור» extension reads those in the admin's
          own browser, extensions/add-to-mehamakor/reader.js); copy images
          (MEH-297 decision 3: text only until MEH-1184); guess from free text
          (no AI: a value comes from structured data — schema.org JSON-LD and
          OpenGraph — or from a tel:/mailto:/social link on the page).
Related:  services/outside_fetch.py (fetch_page: SSRF guard, robots, rate) ·
          frontend/lib/extension-import.js (the v1 prefill contract that
          SiteScan.as_import_payload fills) · services/business_identity.py:132
          (instagram_key, facebook_key: the one URL normaliser) ·
          utils/phone.py:83 (local_digits) · data/cities.py:260 (canonical_city).
History:  MEH-297 (creation, 14/12/2026). extruct was the plan; its install
          needs a pyproject.toml edit, so the JSON-LD and OpenGraph reading is
          done with the standard library (html.parser + json), which covers
          what Wix, Shopify and WooCommerce emit. Microdata/RDFa are not read.
          MEH-3457 (21/12/2026): `platform` (shopify / woocommerce) for the
          signup import's store product list.
"""

from __future__ import annotations

import codecs
import json
import logging
import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import Any
from urllib.parse import parse_qs, urlsplit

from app.data.cities import canonical_city
from app.services.business_identity import facebook_key, instagram_key, website_key
from app.services.outside_fetch import FetchRefused, Page, fetch_page
from app.utils.phone import local_digits

logger = logging.getLogger(__name__)

MAX_PRODUCTS = 50
_TEXT_CAP = {"name": 200, "description": 2000, "address": 300, "product": 200}
_PAYLOAD_VERSION = 1

# schema.org types that describe the business itself (LocalBusiness and the
# subtypes food sites use). Organization is a weaker fallback.
_BUSINESS_TYPES = {
    "localbusiness", "foodestablishment", "bakery", "restaurant", "cafeorcoffeeshop",
    "store", "grocerystore", "liquorstore", "winery", "brewery", "distillery",
    "farm", "foodservice", "shop", "onlinestore", "onlinebusiness",
}  # fmt: skip
_ORG_TYPES = {"organization", "corporation"}
_PRODUCT_TYPES = {"product", "menuitem", "individualproduct", "productmodel"}
# MEH-3457: what a Shopify or WooCommerce page prints on every page.
_PLATFORM_MARKS = (
    ("shopify", ("cdn.shopify.com", "shopify.theme")),
    ("woocommerce", ("wp-content/plugins/woocommerce", "woocommerce-page")),
    # MEH-4407 prefill: a site QuickFood runs takes orders online (nuna-rest.co.il
    # shows the QuickFood mark on every page, measured 22/12). No product list
    # is asked for it (services/store_products.py knows only the two above).
    ("quickfood", ("quickfood.co.il/quickfood-mark",)),
)
_DAY_NAMES = {
    "mo": "Monday", "tu": "Tuesday", "we": "Wednesday", "th": "Thursday",
    "fr": "Friday", "sa": "Saturday", "su": "Sunday",
}  # fmt: skip


# --- the page as data --------------------------------------------------------


class _PageReader(HTMLParser):
    """Collects JSON-LD blocks, <meta> tags, <title> and every <a href>."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.json_ld: list[str] = []
        self.meta: dict[str, str] = {}
        self.links: list[str] = []
        self.title = ""
        self._in_ld = False
        self._in_title = False
        self._buf: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        a = {k.lower(): (v or "") for k, v in attrs}
        if (
            tag == "script"
            # "application/ld+json; charset=utf-8" counts too
            and a.get("type", "").split(";")[0].lower().strip() == "application/ld+json"
        ):
            self._in_ld, self._buf = True, []
        elif tag == "meta":
            key = (a.get("property") or a.get("name") or "").lower().strip()
            if key and "content" in a and key not in self.meta:
                self.meta[key] = a["content"].strip()
        elif tag == "a" and a.get("href"):
            self.links.append(a["href"].strip())
        elif tag == "title" and not self.title:
            self._in_title, self._buf = True, []

    def handle_data(self, data: str) -> None:
        if self._in_ld or self._in_title:
            self._buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._in_ld:
            self.json_ld.append("".join(self._buf))
            self._in_ld = False
        elif tag == "title" and self._in_title:
            self.title = " ".join("".join(self._buf).split())
            self._in_title = False


# MEH-4891: the encodings a web page is written in. Python knows others that
# are not page text; a page that names one is read as UTF-8.
_PAGE_ENCODINGS = {
    *("utf-8", "utf-8-sig", "utf-16", "utf-16-le", "utf-16-be", "ascii"),
    *("cp1250", "cp1251", "cp1252", "cp1253", "cp1255", "cp1256", "cp862"),
    *("iso8859-1", "iso8859-2", "iso8859-5", "iso8859-6", "iso8859-8", "iso8859-15"),
    "koi8-r",
}


def _decode_page(page: Page) -> str:
    match = re.search(r"charset=([\w-]+)", page.content_type, re.I)
    for encoding in (match.group(1) if match else "utf-8", "utf-8"):
        try:
            if codecs.lookup(encoding).name not in _PAGE_ENCODINGS:
                continue
            return page.body.decode(encoding)
        except (LookupError, UnicodeDecodeError):
            continue
    return page.body.decode("utf-8", "replace")


def _json_nodes(raw: str) -> Iterator[dict[str, Any]]:
    """Every object in one JSON-LD block, @graph and nested values included."""
    text = raw.strip().removeprefix("<!--").removesuffix("-->").strip()
    text = text.removeprefix("//<![CDATA[").removesuffix("//]]>").strip()
    try:
        data = json.loads(text, strict=False)
    except (ValueError, RecursionError):  # RecursionError: "[[[[…" nested deep
        return
    stack: list[Any] = [data]
    seen = 0
    while stack and seen < 2000:
        item = stack.pop()
        seen += 1
        if isinstance(item, list):
            stack.extend(reversed(item))
        elif isinstance(item, dict):
            yield item
            stack.extend(v for v in item.values() if isinstance(v, (dict, list)))


def _types(node: dict[str, Any]) -> set[str]:
    raw = node.get("@type")
    values = raw if isinstance(raw, list) else [raw]
    return {str(v).rsplit("/", 1)[-1].lower() for v in values if v}


def _ld_text(value: Any, cap: int) -> str | None:
    if isinstance(value, list):
        value = next((v for v in value if isinstance(v, str) and v.strip()), None)
    if isinstance(value, dict):
        value = value.get("@value") or value.get("name")
    if not isinstance(value, str):
        return None
    cleaned = " ".join(value.split())
    return cleaned[:cap] if cleaned else None


# --- what a scan returns -----------------------------------------------------


@dataclass
class Found:
    value: Any
    source: str  # "json-ld" · "opengraph" · "meta" · "link" · "title" · "page"


@dataclass
class SiteScan:
    url: str
    ok: bool
    reason: str | None = None  # why nothing was read (FetchRefused.reason)
    fields: dict[str, Found] = field(default_factory=dict)

    def put(self, name: str, value: Any, source: str) -> None:
        if value and name not in self.fields:
            self.fields[name] = Found(value, source)

    def value(self, name: str) -> Any:
        found = self.fields.get(name)
        return found.value if found else None

    def as_dict(self) -> dict[str, Any]:
        return {
            "url": self.url,
            "ok": self.ok,
            "reason": self.reason,
            "fields": {
                k: {"value": f.value, "source": f.source}
                for k, f in self.fields.items()
            },
        }

    def as_import_payload(self) -> dict[str, Any]:
        """The v1 prefill record frontend/lib/extension-import.js reads, so an
        admin draft can be filled from a site the same way the extension fills
        one from Instagram. Products and email are not in v1 and are left out."""
        hours = self.value("opening_hours") or []
        return {
            "v": _PAYLOAD_VERSION,
            "source": "website",
            "source_url": self.url,
            "name": self.value("name") or "",
            "phone": self.value("phone") or "",
            "city": self.value("city") or "",
            "address": self.value("address") or "",
            "description": self.value("description") or "",
            "website": self.url,
            "instagram": self.value("instagram") or "",
            "facebook": self.value("facebook") or "",
            "whatsapp_group": self.value("whatsapp_group") or "",
            "opening_hours": "\n".join(hours),
            "external_category": "",
            "google_place_id": "",
            "category_slugs": [],
            "photos": [],
        }


# --- reading the structured data ---------------------------------------------


def _business_node(nodes: list[dict[str, Any]]) -> dict[str, Any] | None:
    for wanted in (_BUSINESS_TYPES, _ORG_TYPES):
        for node in nodes:
            if _types(node) & wanted:
                return node
    return None


def _ld_address(value: Any) -> tuple[str | None, str | None]:
    """(street line, city) from a schema.org address."""
    if isinstance(value, list):
        value = value[0] if value else None
    if isinstance(value, str):
        return _ld_text(value, _TEXT_CAP["address"]), None
    if not isinstance(value, dict):
        return None, None
    street = _ld_text(value.get("streetAddress"), _TEXT_CAP["address"])
    city = _ld_text(value.get("addressLocality"), 80)
    return street, canonical_city(city) if city else None


def _ld_day(value: Any) -> str:
    name = str(value).rsplit("/", 1)[-1]
    return _DAY_NAMES.get(name[:2].lower(), name)


# «Sa 00:00-00:00» in the site's own text, with the days written before it.
_CLOSED_TEXT = re.compile(
    r"[^\d;]*\b0?(\d{1,2}:\d{2})(?::\d{2})?\s*[-–]\s*0?\1(?::\d{2})?(?![\d:])"
)


# «08:00:00+02:00» and «2026-01-01T08:00» hold the clock; «8:00 AM» stays as is.
_CLOCK = re.compile(
    r"(?:^|T)(\d{1,2}:\d{2})(?::\d{2})?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$"
)


def _ld_clock(value: Any) -> str:
    text = str(value or "").strip()[:40]
    match = _CLOCK.search(text)
    if not match:
        return text[:12]
    return match.group(1).zfill(5) + ("Z" if text.endswith("Z") else "")


def _ld_hours(node: dict[str, Any]) -> list[str]:
    """Opening hours as lines: «Monday 08:00-16:00» or the site's own text
    («Mo-Fr 08:00-16:00»), never reworded. A day that opens and closes at the
    same time is closed that day (schema.org), so it gets no line: read as
    hours, «Saturday 00:00-00:00» marks the business open on Shabbat."""
    lines: list[str] = []
    specs = node.get("openingHoursSpecification")
    for spec in specs if isinstance(specs, list) else [specs]:
        if not isinstance(spec, dict) or not spec.get("opens"):
            continue
        opens, closes = _ld_clock(spec["opens"]), _ld_clock(spec.get("closes"))
        # «06:00Z» is an hour in London: which one it is here depends on the
        # day of the year, so it gives no line rather than a wrong one.
        if opens == closes or "Z" in (opens + closes):
            continue
        days = spec.get("dayOfWeek")
        for day in days if isinstance(days, list) else [days]:
            if day:
                lines.append(f"{_ld_day(day)} {opens}-{closes}")
    raw = node.get("openingHours")
    # Cut before the pattern runs: on a long line of letters it goes over the
    # text again from every place in it, and the page is anyone's.
    for text in raw[:50] if isinstance(raw, list) else [raw]:
        if not isinstance(text, str):
            continue
        text = " ".join(_CLOSED_TEXT.sub("", text[:300]).split()).strip(" ,;")
        if text:
            lines.append(text[:100])
    return lines[:21]


def _ld_price(offers: Any) -> tuple[str, bool] | None:
    """(«45 ILS», is a «from» price). A range («lowPrice», «minPrice» with no
    equal max) is a «from» price: a cake «from 250» must not read as 250."""
    offer = offers[0] if isinstance(offers, list) and offers else offers
    if not isinstance(offer, dict):
        return None
    spec = offer.get("priceSpecification")
    spec = spec[0] if isinstance(spec, list) and spec else spec
    spec = spec if isinstance(spec, dict) else {}
    candidates = (
        (offer.get("price"), None, False),
        (spec.get("price"), None, False),
        (offer.get("lowPrice"), offer.get("highPrice"), True),
        (spec.get("minPrice"), spec.get("maxPrice"), True),
    )
    for price, top, is_range in candidates:
        # A price is a number or a short string; a dict or a list is not one.
        if isinstance(price, (int, float, str)) and str(price).strip():
            currency = offer.get("priceCurrency") or spec.get("priceCurrency") or ""
            currency = currency if isinstance(currency, str) else ""
            text = f"{str(price).strip()[:20]} {currency.strip()[:5]}".strip()
            return text, is_range and str(top) != str(price)
    return None


def _offer_prices(nodes: list[dict[str, Any]]) -> dict[int, tuple[str, bool]]:
    """Price of a Product that sits inside an Offer («hasOfferCatalog →
    Offer{itemOffered: Product, price}»): the price is on the Offer, not the
    Product. Keyed by the Product object's id()."""
    prices: dict[int, tuple[str, bool]] = {}
    for node in nodes:
        item = node.get("itemOffered")
        if "offer" in _types(node) and isinstance(item, dict):
            price = _ld_price(node)
            if price:
                prices[id(item)] = price
    return prices


def _ld_products(nodes: list[dict[str, Any]]) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    offer_prices = _offer_prices(nodes)
    for node in nodes:
        if not _types(node) & _PRODUCT_TYPES:
            continue
        name = _ld_text(node.get("name"), _TEXT_CAP["product"])
        if not name or name in seen:
            continue
        seen.add(name)
        item = {"name": name}
        price = _ld_price(node.get("offers")) or offer_prices.get(id(node))
        if price:
            item["price"] = price[0]
            if price[1]:
                item["price_from"] = "true"
        out.append(item)
        if len(out) >= MAX_PRODUCTS:
            break
    return out


def _ld_phone(value: Any) -> str | None:
    text = _ld_text(value, 40)
    return local_digits(text) if text else None


def _read_business(scan: SiteScan, node: dict[str, Any]) -> None:
    scan.put("name", _ld_text(node.get("name"), _TEXT_CAP["name"]), "json-ld")
    scan.put("phone", _ld_phone(node.get("telephone")), "json-ld")
    email = _ld_text(node.get("email"), 200)
    scan.put("email", email.removeprefix("mailto:") if email else None, "json-ld")
    street, city = _ld_address(node.get("address"))
    scan.put("address", street, "json-ld")
    scan.put("city", city, "json-ld")
    scan.put("opening_hours", _ld_hours(node), "json-ld")
    scan.put(
        "description",
        _ld_text(node.get("description"), _TEXT_CAP["description"]),
        "json-ld",
    )
    same_as = node.get("sameAs")
    for link in same_as if isinstance(same_as, list) else [same_as]:
        if isinstance(link, str):
            _read_link(scan, link, "json-ld")


def _read_meta(scan: SiteScan, meta: dict[str, str], title: str) -> None:
    scan.put("name", _ld_text(meta.get("og:site_name"), _TEXT_CAP["name"]), "opengraph")
    # Facebook's business OG tags (business:contact_data:*), used by some builders.
    scan.put(
        "phone", _ld_phone(meta.get("business:contact_data:phone_number")), "opengraph"
    )
    street = _ld_text(
        meta.get("business:contact_data:street_address"), _TEXT_CAP["address"]
    )
    scan.put("address", street, "opengraph")
    locality = _ld_text(meta.get("business:contact_data:locality"), 80)
    scan.put("city", canonical_city(locality) if locality else None, "opengraph")
    desc = meta.get("og:description") or meta.get("description")
    source = "opengraph" if meta.get("og:description") else "meta"
    scan.put("description", _ld_text(desc, _TEXT_CAP["description"]), source)
    scan.put("name", _ld_text(meta.get("og:title"), _TEXT_CAP["name"]), "opengraph")
    scan.put("name", _ld_text(title, _TEXT_CAP["name"]), "title")


def _whatsapp_phone(link: str) -> str | None:
    parts = urlsplit(link)
    host = (parts.hostname or "").lower()
    if host == "wa.me":
        return _ld_phone(parts.path.strip("/").split("/", 1)[0])
    if host in ("api.whatsapp.com", "web.whatsapp.com"):
        return _ld_phone(parse_qs(parts.query).get("phone", [""])[0])
    return None


def _link_host(link: str) -> str:
    """The link's host without `www.`/`m.`, lower case; "" when it has none.
    Matched by equality, never by substring (CodeQL py/incomplete-url-substring-sanitization)."""
    try:
        parts = urlsplit(link)
        if parts.port is not None:  # "instagram.com:abc/x" is no profile link
            return ""
        host = (parts.hostname or "").lower()
    except ValueError:
        return ""
    for prefix in ("www.", "m."):
        host = host.removeprefix(prefix)
    return host


# Mehamakor's own profiles, as frontend/lib/brand-profiles.js spells them
# (instagram.com/mehamakor, facebook.com/mehamakor; the old handle
# meha_makor, ours until 18/12/2026, stays ignored too). A page that links to
# us, or our own business page that was scanned, is not the business's own
# account (MEH-297, 14/12: the scan of a Mehamakor page returned our footer's
# Facebook). tests/test_meh297_admin_scan.py reads brand-profiles.js and
# fails when a profile there is not ignored here.
_OWN_INSTAGRAM = frozenset({"mehamakor", "meha_makor"})
_OWN_FACEBOOK = frozenset({"mehamakor"})


def _read_link(scan: SiteScan, link: str, source: str) -> None:
    lower = link.lower()
    if lower.startswith("tel:"):
        scan.put("phone", _ld_phone(link[4:]), source)
        return
    if lower.startswith("mailto:"):
        scan.put("email", link[7:].split("?", 1)[0].strip()[:200] or None, source)
        return
    host = _link_host(link)
    if host == "chat.whatsapp.com":
        scan.put(
            "whatsapp_group", link[:300], source
        )  # MEH-4443: column is String(300)
    elif host in ("wa.me", "api.whatsapp.com", "web.whatsapp.com"):
        scan.put("whatsapp", _whatsapp_phone(link), source)
    elif host == "instagram.com":
        handle = instagram_key(link)
        if handle not in _OWN_INSTAGRAM:
            scan.put("instagram", handle, source)
    elif host in ("facebook.com", "fb.com"):
        page = facebook_key(link)
        if page and page not in _OWN_FACEBOOK:
            # MEH-297: a profile.php link is the id in its query; cutting the
            # query left a link to no one (pri-teva's page, 14/12).
            if page.startswith("id:"):
                url = f"https://www.facebook.com/profile.php?id={page[3:]}"
            else:
                url = link.split("?", 1)[0]
            scan.put("facebook", url[:200], source)  # MEH-4443: column is String(200)


def _own_business_node(
    nodes: list[dict[str, Any]], site_name: str
) -> dict[str, Any] | None:
    """The page's business node, unless it names the platform and not the site."""
    business = _business_node(nodes)
    if business and not _types(business) & _BUSINESS_TYPES and site_name:
        # MEH-297: a site built on an ordering platform carries the platform's
        # own Organization node (nuna-rest.co.il, on QuickFood, names
        # «QuickFood» there and «נונה» in og:site_name, measured 21/12). A
        # plain Organization names the business only when it agrees with
        # og:site_name; a LocalBusiness node is always the business's own.
        if _ld_text(business.get("name"), _TEXT_CAP["name"]) != site_name:
            return None
    return business


def _store_builder(html: str) -> str | None:
    lower = html.lower()
    return next(
        (name for name, marks in _PLATFORM_MARKS if any(m in lower for m in marks)),
        None,
    )


def read_html(url: str, html: str) -> SiteScan:
    """Everything the page states about the business. Pure: no network."""
    reader = _PageReader()
    reader.feed(html)
    reader.close()
    nodes = [n for raw in reader.json_ld for n in _json_nodes(raw)]
    scan = SiteScan(url=url, ok=True)
    site_name = (reader.meta.get("og:site_name") or "").strip()
    business = _own_business_node(nodes, site_name)
    if business:
        _read_business(scan, business)
    _read_meta(scan, reader.meta, reader.title)
    for link in reader.links:
        _read_link(scan, link, "link")
    scan.put("products", _ld_products(nodes), "json-ld")
    # MEH-3457: which store builder made the page, so a caller can ask that
    # builder's own product list (services/store_products.py). Marks the
    # builders print on every page; a site that names none is "".
    platform = _store_builder(html)
    if platform is not None:
        scan.put("platform", platform, "page")
    if "/" in (website_key(url) or ""):
        # MEH-297: on an ordering platform where the business is the path
        # (mypips.app/sandraperot), the title and meta description are the
        # platform's own («mypips היא מערכת ניהול ההזמנות…», measured 14/12).
        scan.fields = {
            k: f for k, f in scan.fields.items() if f.source in ("json-ld", "link")
        }
    return scan


def normalize_url(raw: str) -> str | None:
    """A bare host name gets `https://` in front; an http link is read over
    https (the guard fetches https only). None when it is not a web address."""
    text = (raw or "").strip()
    if not text or any(c.isspace() for c in text):
        return None
    if "://" not in text:
        text = "https://" + text
    try:
        parts = urlsplit(text)
        parts.port  # noqa: B018 -- raises ValueError for ":99999" / ":abc"
    except ValueError:
        return None
    if (
        parts.scheme not in ("http", "https")
        or not parts.hostname
        or "." not in parts.hostname
    ):
        return None
    return parts._replace(scheme="https", fragment="").geturl()


def scan_site(raw_url: str, fetch: Callable[[str], Page] = fetch_page) -> SiteScan:
    """Read one business website. Never raises for a site problem: a page that
    cannot be read comes back with ok=False and the reason."""
    url = normalize_url(raw_url)
    if url is None:
        return SiteScan(url=raw_url, ok=False, reason="bad_url")
    try:
        page = fetch(url)
        if "html" not in page.content_type.lower() and page.body.lstrip()[:1] != b"<":
            return SiteScan(url=page.url, ok=False, reason="not_html")
        return read_html(page.url, _decode_page(page))
    except FetchRefused as exc:
        return SiteScan(url=url, ok=False, reason=exc.reason)
    except Exception:  # noqa: BLE001 -- the promise above: a site never crashes the caller
        logger.exception("site_scan: unexpected error reading %s", url)
        return SiteScan(url=url, ok=False, reason="error")
