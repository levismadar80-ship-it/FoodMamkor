"""MEH-297 + MEH-3457: the signup opener reads a business's own website or a
photo of its menu before there is an account (routers/signup_import.py), and
turns a store's products into review rows (services/store_products.py).

No test reaches the network or the AI: the fetch is a stub that returns pages
by URL, and `read_menu` is patched at the router.
"""

from __future__ import annotations

import json
import time
from decimal import Decimal

import pytest

from app.routers import signup_import as route
from app.schemas.menu_import import MenuRow
from app.services import store_products
from app.services.outside_fetch import FetchRefused, Page
from app.services.site_scan import read_html

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64

SHOP_URL = "https://bakery.example.co.il/"
# A Shopify home page: it names its CDN and marks up only one product.
SHOP_HTML = (
    '<html><head><title>מאפיית הדוגמה</title>'
    '<link href="https://cdn.shopify.com/s/files/theme.css" rel="stylesheet">'
    '<script type="application/ld+json">'
    + json.dumps(
        {
            "@type": "Bakery",
            "name": "מאפיית הדוגמה",
            "telephone": "054-1234567",
            "address": {"@type": "PostalAddress", "streetAddress": "הרצל 1", "addressLocality": "חיפה"},
        },
        ensure_ascii=False,
    )
    + "</script>"
    '<script type="application/ld+json">'
    + json.dumps({"@type": "Product", "name": "חלה", "offers": {"price": "22", "priceCurrency": "ILS"}}, ensure_ascii=False)
    + "</script></head><body></body></html>"
)
SHOP_JSON = {
    "products": [
        {
            "title": "חלה",
            "body_html": "<p>חלה <b>מתוקה</b></p>",
            "variants": [{"title": "Default Title", "price": "22.00"}],
        },
        {
            "title": "עוגת שמרים",
            "body_html": "",
            "variants": [
                {"title": "קטנה", "price": "45.00"},
                {"title": "גדולה", "price": "70.00"},
            ],
        },
        {"title": "", "variants": []},  # no name: dropped
    ]
}


def _fetcher(pages: dict[str, bytes], seen: list[str] | None = None):
    def fetch(url: str) -> Page:
        if seen is not None:
            seen.append(url)
        if url not in pages:
            raise FetchRefused("http_404")
        body = pages[url]
        kind = "application/json" if body.lstrip()[:1] in (b"{", b"[") else "text/html"
        return Page(url=url, status=200, content_type=kind, body=body)

    return fetch


# --- store_products ---------------------------------------------------------------


def test_shopify_list_wins_over_the_one_marked_up_product():
    scan = read_html(SHOP_URL, SHOP_HTML)
    assert scan.value("platform") == "shopify"
    seen: list[str] = []
    fetch = _fetcher(
        {"https://bakery.example.co.il/products.json?limit=250": json.dumps(SHOP_JSON, ensure_ascii=False).encode()},
        seen,
    )
    rows = store_products.products_for(scan, fetch)
    assert [r.name for r in rows] == ["חלה", "עוגת שמרים"]
    assert rows[0].price_min == Decimal("22.00")
    assert rows[0].description == "חלה מתוקה"
    assert rows[0].variants == []  # «Default Title» is no size
    assert rows[1].price_min == Decimal("45.00")
    assert [(v.name, v.price) for v in rows[1].variants] == [("קטנה", Decimal("45.00")), ("גדולה", Decimal("70.00"))]
    # only the host the owner gave was asked
    assert seen == ["https://bakery.example.co.il/products.json?limit=250"]


def test_woocommerce_prices_come_in_minor_units():
    rows = store_products._woo_rows(
        [
            {"name": "שמן זית 750 מ\"ל", "short_description": "<p>כבישה קרה</p>",
             "prices": {"price": "8900", "currency_minor_unit": 2}},
            {"name": "מארז", "prices": {"price": "0", "currency_minor_unit": 2}},
        ]
    )
    assert rows[0].price_min == Decimal("89.00")
    assert rows[0].description == "כבישה קרה"
    # a zero price is no price: the owner is asked to type one
    assert rows[1].price_min is None and rows[1].uncertain == ["price"]


def test_a_store_list_that_cannot_be_read_falls_back_to_the_page():
    scan = read_html(SHOP_URL, SHOP_HTML)
    rows = store_products.products_for(scan, _fetcher({}))
    assert [(r.name, r.price_min) for r in rows] == [("חלה", Decimal("22.00"))]


def test_a_site_that_is_no_store_asks_for_no_list():
    scan = read_html(SHOP_URL, "<html><title>עמוד</title></html>")
    seen: list[str] = []
    assert store_products.store_rows(scan, _fetcher({}, seen)) == []
    assert seen == []


def test_a_hostile_description_is_read_in_no_time():
    """A 5 MB string of «<» took hours in the tag regex (rule-5a review)."""
    started = time.perf_counter()
    assert len(store_products._plain_text("<" * 5_000_000, 500)) == 500
    assert time.perf_counter() - started < 5


def test_price_reading():
    assert store_products._store_price("45 ILS") == Decimal("45.00")
    assert store_products._store_price("12,90") == Decimal("12.90")
    assert store_products._store_price("1,250 ILS") == Decimal("1250.00")
    assert store_products._store_price("1,200.00") == Decimal("1200.00")
    assert store_products._store_price(0) is None
    assert store_products._store_price("20000") is None
    assert store_products._store_price(True) is None


# --- the routes ----------------------------------------------------------------


@pytest.fixture
def fake_site(monkeypatch):
    seen: dict[str, object] = {}

    def fake_scan(url: str):
        seen["url"] = url
        return read_html(SHOP_URL, SHOP_HTML)

    monkeypatch.setattr(route, "scan_site", fake_scan)
    monkeypatch.setattr(route, "products_for", lambda scan: store_products.page_rows(scan))
    return seen


def test_scan_refuses_without_the_ownership_tick(client, fake_site):
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": False})
    assert r.status_code == 422
    assert r.json()["detail"]["code"] == "signup_import_not_confirmed"
    assert "url" not in fake_site  # nothing was fetched


def test_scan_returns_the_details_and_rows_and_needs_no_account(client, fake_site):
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": True})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ok"] is True
    assert body["name"] == "מאפיית הדוגמה"
    assert body["phone"] == "0541234567"
    assert body["city"] == "חיפה"
    assert body["address"] == "הרצל 1"
    assert body["products"][0]["name"] == "חלה"
    assert fake_site["url"] == SHOP_URL
    # MEH-4407 prefill: the presence check reads these for «how do customers order?»
    assert body["store"] == "shopify"
    assert body["whatsapp_link"] is False


def test_scan_names_quickfood_as_the_store_of_a_site_it_runs(client, monkeypatch):
    # The mark as nuna-rest.co.il prints it (measured 22/12).
    html = '<html><body><img src="https://quickfood.co.il/quickfood-mark.png"></body></html>'
    monkeypatch.setattr(route, "scan_site", lambda url: read_html(SHOP_URL, html))
    monkeypatch.setattr(route, "products_for", lambda scan: [])
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": True})
    assert r.status_code == 200, r.text
    assert r.json()["store"] == "quickfood"


def test_scan_says_when_the_page_links_to_a_whatsapp_chat(client, monkeypatch):
    html = '<html><body><a href="https://wa.me/972541234567">וואטסאפ</a></body></html>'
    monkeypatch.setattr(route, "scan_site", lambda url: read_html(SHOP_URL, html))
    monkeypatch.setattr(route, "products_for", lambda scan: [])
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": True})
    assert r.status_code == 200, r.text
    assert r.json()["whatsapp_link"] is True
    assert r.json()["store"] is None


def test_scan_of_an_unreachable_site_says_why(client, monkeypatch):
    from app.services.site_scan import SiteScan

    monkeypatch.setattr(route, "scan_site", lambda url: SiteScan(url=url, ok=False, reason="timeout"))
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": True})
    assert r.status_code == 200
    assert r.json()["ok"] is False and r.json()["reason"] == "timeout"
    assert r.json()["products"] == []


def test_scan_says_the_same_of_every_host_that_is_not_on_the_internet(client, monkeypatch):
    from app.services.site_scan import SiteScan

    monkeypatch.setattr(route, "scan_site", lambda url: SiteScan(url=url, ok=False, reason="private_address"))
    r = client.post("/register/producer/import/scan", json={"url": SHOP_URL, "owner_confirmed": True})
    assert r.json()["reason"] == "unresolvable"


@pytest.fixture
def fake_reader(monkeypatch):
    seen: dict[str, object] = {}

    def fake(files, source=None):
        seen["files"] = files
        seen["source"] = source
        return [MenuRow(name="לחם מחמצת", price_min=Decimal("32"))]

    monkeypatch.setattr(route, "read_menu", fake)
    return seen


def test_read_refuses_without_the_ownership_tick(client, fake_reader):
    r = client.post("/register/producer/import/read", files=[("files", ("m.jpg", JPEG, "image/jpeg"))])
    assert r.status_code == 422
    assert "files" not in fake_reader  # the AI was never called


def test_read_returns_rows_before_any_account(client, fake_reader):
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", JPEG, "image/jpeg"))],
        data={"owner_confirmed": "true"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["rows"][0]["name"] == "לחם מחמצת"
    assert [m for m, _ in fake_reader["files"]] == ["image/jpeg"]


def test_read_tells_the_reader_the_files_are_wolt_screenshots(client, fake_reader):
    # MEH-4590: the signup Wolt way sends source=wolt with each batch.
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("s.png", JPEG, "image/jpeg"))],
        data={"owner_confirmed": "true", "source": "wolt"},
    )
    assert r.status_code == 200, r.text
    assert fake_reader["source"] == "wolt"


def test_read_of_a_plain_menu_names_no_source(client, fake_reader):
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", JPEG, "image/jpeg"))],
        data={"owner_confirmed": "true"},
    )
    assert r.status_code == 200, r.text
    assert fake_reader["source"] is None


def test_read_refuses_a_source_that_is_not_wolt(client, fake_reader):
    # A closed list: no URL or other platform name reaches the reader.
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", JPEG, "image/jpeg"))],
        data={"owner_confirmed": "true", "source": "https://wolt.com/x"},
    )
    assert r.status_code == 422
    assert "files" not in fake_reader


def test_one_wolt_store_of_four_reads_fits_the_hourly_limit(client, fake_reader):
    # MEH-4590: 20 screenshots are 4 reads of 5; all four must pass.
    for _ in range(4):
        r = client.post(
            "/register/producer/import/read",
            files=[("files", ("s.png", JPEG, "image/jpeg"))],
            data={"owner_confirmed": "true", "source": "wolt"},
        )
        assert r.status_code == 200, r.text


def test_read_stops_when_the_signup_share_of_the_day_is_spent(client, fake_reader, monkeypatch):
    monkeypatch.setattr(route.ai_budget, "allow_share", lambda name, per_day: False)
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", JPEG, "image/jpeg"))],
        data={"owner_confirmed": "true"},
    )
    assert r.status_code == 503
    assert r.json()["detail"]["code"] == "signup_import_unavailable"
    assert "files" not in fake_reader


def test_read_sniffs_the_bytes(client, fake_reader):
    r = client.post(
        "/register/producer/import/read",
        files=[("files", ("m.jpg", b"<html>no image</html>" + b"\x00" * 20, "image/jpeg"))],
        data={"owner_confirmed": "true"},
    )
    assert r.status_code == 415
    assert "files" not in fake_reader
