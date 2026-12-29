"""MEH-297: scan_site reads a business website (services/site_scan.py) through
the shared outside-fetch guard (services/outside_fetch.py).

No test here reaches the network: pages are strings, DNS is a stub, and HTTP
goes through httpx.MockTransport.
"""

from __future__ import annotations

import gzip
import zlib
import json
import socket
import threading
import time

import httpx
import pytest

from app.services import outside_fetch, site_scan
from app.services.outside_fetch import FetchRefused, Page, check_url, fetch_page
from app.services.site_scan import normalize_url, read_html, scan_site

PUBLIC = "93.184.216.34"


def _resolver(table: dict[str, list[str]]):
    def resolve(host: str, port: int) -> list[str]:
        return table.get(host, [PUBLIC])

    return resolve


def _ld(*blocks: object) -> str:
    return "".join(
        f'<script type="application/ld+json">{json.dumps(b, ensure_ascii=False)}</script>'
        for b in blocks
    )


@pytest.fixture(autouse=True)
def _no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(outside_fetch, "HOST_INTERVAL_S", 0.0)
    outside_fetch._robots_cache.clear()
    outside_fetch._host_next.clear()


# --- reading a page ------------------------------------------------------------

# The business node of the live Mehamakor page of «מגבנא» (14/12/2026), cut
# down: a FoodEstablishment whose prices sit on the Offer, not on the Product.
MAGBENA_LD = {
    "@context": "https://schema.org",
    "@graph": [
        {"@type": "WebPage", "name": "מגבנא — חלב וגבינות ברעננה | מהמקור"},
        {
            "@type": "FoodEstablishment",
            "name": "מגבנא",
            "telephone": "054-4939627",
            "address": {"@type": "PostalAddress", "addressLocality": "רעננה"},
            "sameAs": ["https://www.instagram.com/magbena_greendairy/"],
            "hasOfferCatalog": {
                "@type": "OfferCatalog",
                "itemListElement": [
                    {
                        "@type": "Offer",
                        "itemOffered": {
                            "@type": "Product",
                            "name": "טירמיסו תמרים וקשיו",
                        },
                        "priceSpecification": {
                            "@type": "PriceSpecification",
                            "minPrice": "45",
                            "maxPrice": "45",
                            "priceCurrency": "ILS",
                        },
                    }
                ],
            },
        },
    ],
}


def test_a_business_node_gives_name_phone_city_socials_and_offer_prices() -> None:
    scan = read_html(
        "https://example.co.il/", f"<html><head>{_ld(MAGBENA_LD)}</head></html>"
    )
    assert scan.ok
    assert scan.value("name") == "מגבנא"
    assert scan.fields["name"].source == "json-ld"
    assert scan.value("phone") == "0544939627"
    assert scan.value("city") == "רעננה"
    assert scan.value("instagram") == "magbena_greendairy"
    assert scan.value("products") == [
        {"name": "טירמיסו תמרים וקשיו", "price": "45 ILS"}
    ]


def test_a_price_range_is_a_from_price_and_an_equal_range_is_not() -> None:
    # T4 (cakes «החל מ-250 ₪»): the low end of a range must not read as the price.
    nodes = [
        {
            "@type": "Product",
            "name": "עוגת יום הולדת",
            "offers": {"lowPrice": "250", "priceCurrency": "ILS"},
        },
        {
            "@type": "Product",
            "name": "עוגת גבינה",
            "offers": {"priceSpecification": {"minPrice": "120", "maxPrice": "120"}},
        },
    ]
    products = read_html("https://example.co.il/", _ld(*nodes)).value("products")
    assert products == [
        {"name": "עוגת יום הולדת", "price": "250 ILS", "price_from": "true"},
        {"name": "עוגת גבינה", "price": "120"},
    ]


def test_opening_hours_from_specification_and_from_text() -> None:
    node = {
        "@type": "Bakery",
        "name": "מאפייה",
        "openingHoursSpecification": [
            {
                "dayOfWeek": ["https://schema.org/Sunday", "Monday"],
                "opens": "08:00:00",
                "closes": "14:00:00",
            }
        ],
        "openingHours": "Fr 07:00-13:00",
    }
    scan = read_html("https://example.co.il/", _ld(node))
    assert scan.value("opening_hours") == [
        "Sunday 08:00-14:00",
        "Monday 08:00-14:00",
        "Fr 07:00-13:00",
    ]


@pytest.mark.parametrize(
    ("opens", "closes", "kept"),
    [
        ("00:00", "00:00", False),
        ("00:00:00", "00:00", False),
        ("09:00", "09:00", False),
        ("00:00", "23:59", True),
        ("00:00", "24:00", True),
    ],
)
def test_a_day_that_opens_and_closes_at_once_is_closed(opens, closes, kept) -> None:
    """schema.org writes a closed day as 00:00-00:00; read as hours it marked
    the business open on Shabbat."""
    node = {
        "@type": "Bakery",
        "name": "מאפייה",
        "openingHoursSpecification": [
            {"dayOfWeek": "Friday", "opens": "07:00", "closes": "13:00"},
            {"dayOfWeek": "Saturday", "opens": opens, "closes": closes},
        ],
        "openingHours": ["Su 08:00-14:00", f"Sa {opens}-{closes}"],
    }
    hours = read_html("https://example.co.il/", _ld(node)).value("opening_hours")
    assert "Friday 07:00-13:00" in hours and "Su 08:00-14:00" in hours
    assert [h for h in hours if h.startswith("Sa")] == (
        [f"Saturday {opens}-{closes}", f"Sa {opens}-{closes}"] if kept else []
    )


@pytest.mark.parametrize(
    ("opens", "closes", "line"),
    [
        ("8:00 AM", "8:00 PM", "Friday 8:00 AM-8:00 PM"),
        ("2026-01-01T08:00:00", "2026-01-01T20:00:00", "Friday 08:00-20:00"),
        ("08:00:00+02:00", "20:00:00+02:00", "Friday 08:00-20:00"),
        ("0:00", "00:00", None),
        ("2026-01-01T06:00:00Z", "2026-01-01T18:00:00Z", None),
    ],
)
def test_an_open_day_is_not_read_as_closed(opens, closes, line) -> None:
    spec = {"dayOfWeek": "Friday", "opens": opens, "closes": closes}
    node = {"@type": "Bakery", "name": "מאפייה", "openingHoursSpecification": spec}
    hours = read_html("https://example.co.il/", _ld(node)).value("opening_hours")
    assert (hours or []) == ([line] if line else [])


def test_a_page_of_long_hours_text_is_read_quickly() -> None:
    """The closed-day pattern went over a long line again from every letter:
    one page held the server for hours."""
    node = {
        "@type": "Bakery",
        "name": "מאפייה",
        "openingHours": ["a" * 60_000] * 60 + ["Sa 0:00-00:00"],
    }
    started = time.monotonic()
    read_html("https://example.co.il/", _ld(node))
    assert time.monotonic() - started < 2


def test_a_closed_day_leaves_the_open_days_written_beside_it() -> None:
    texts = [
        "Mo-Fr 08:00-16:00, Sa 00:00-00:00",
        "Sa,Su 00:00-00:00; Fr 07:00-13:00",
        "Fr 08:00-12:00 Sa 00:00-00:00",
    ]
    node = {"@type": "Bakery", "name": "מאפייה", "openingHours": texts}
    assert read_html("https://example.co.il/", _ld(node)).value("opening_hours") == [
        "Mo-Fr 08:00-16:00",
        "Fr 07:00-13:00",
        "Fr 08:00-12:00",
    ]


def test_a_street_address_and_a_product_with_its_own_offer() -> None:
    nodes = [
        {"@type": "WebSite", "name": "not the business"},
        {
            "@type": ["Store", "LocalBusiness"],
            "name": "משק",
            "address": {"streetAddress": "הגפן 3", "addressLocality": "כפר תבור"},
            "email": "mailto:hi@example.co.il",
        },
        {
            "@type": "Product",
            "name": "שמן זית 1 ליטר",
            "offers": {"price": "90", "priceCurrency": "ILS"},
        },
    ]
    scan = read_html("https://example.co.il/", _ld(*nodes))
    assert scan.value("name") == "משק"
    assert scan.value("address") == "הגפן 3"
    assert scan.value("email") == "hi@example.co.il"
    assert scan.value("products") == [{"name": "שמן זית 1 ליטר", "price": "90 ILS"}]


def test_without_structured_data_opengraph_then_title_and_links_fill_in() -> None:
    html = """<html><head><title>  מאפיית   הגליל </title>
      <meta property="og:description" content="לחם מחמצת מכוסמין">
      </head><body>
      <a href="tel:04-6900000">טלפון</a>
      <a href="https://wa.me/972501234567">וואטסאפ</a>
      <a href="https://chat.whatsapp.com/AbCdEf">קבוצה</a>
      <a href="https://www.instagram.com/galil.bakery/?hl=he">אינסטגרם</a>
      <a href="https://www.facebook.com/galilbakery?ref=x">פייסבוק</a>
      <a href="https://www.facebook.com/sharer/sharer.php?u=x">שיתוף</a>
      </body></html>"""
    scan = read_html("https://example.co.il/", html)
    assert (scan.value("name"), scan.fields["name"].source) == ("מאפיית הגליל", "title")
    assert (scan.value("description"), scan.fields["description"].source) == (
        "לחם מחמצת מכוסמין",
        "opengraph",
    )
    assert scan.value("phone") == "046900000"
    assert scan.value("whatsapp") == "0501234567"
    assert scan.value("whatsapp_group") == "https://chat.whatsapp.com/AbCdEf"
    assert scan.value("instagram") == "galil.bakery"
    assert scan.value("facebook") == "https://www.facebook.com/galilbakery"


def test_structured_data_wins_over_opengraph_for_the_same_field() -> None:
    html = '<meta property="og:site_name" content="Shop Name">' + _ld(
        {"@type": "LocalBusiness", "name": "השם מהנתונים"}
    )
    assert read_html("https://example.co.il/", html).value("name") == "השם מהנתונים"


def test_a_platforms_own_organization_node_does_not_name_the_business() -> None:
    # Shaped on nuna-rest.co.il (21/12/2026), a restaurant on QuickFood: the
    # page's only Organization node is the platform's, og:site_name is hers.
    html = (
        "<title>נונה · הזמנות אונליין · QuickFood</title>"
        '<meta property="og:site_name" content="נונה">'
        + _ld({"@type": "Organization", "name": "QuickFood", "telephone": "035550000"})
    )
    scan = read_html("https://nuna-rest.co.il/", html)
    assert scan.value("name") == "נונה"
    assert scan.value("phone") is None


def test_an_organization_node_that_agrees_with_og_site_name_is_read() -> None:
    html = '<meta property="og:site_name" content="מאפיית הגליל">' + _ld(
        {"@type": "Organization", "name": "מאפיית הגליל", "telephone": "046900000"}
    )
    scan = read_html("https://galil.example.co.il/", html)
    assert scan.value("name") == "מאפיית הגליל"
    assert scan.value("phone") == "046900000"


def test_broken_json_ld_is_skipped_not_fatal() -> None:
    html = (
        '<script type="application/ld+json">{"@type": "LocalBusiness", name: }</script>'
        '<meta property="og:site_name" content="עסק">'
    )
    scan = read_html("https://example.co.il/", html)
    assert scan.ok and scan.value("name") == "עסק"


def test_on_a_path_tenant_platform_the_platforms_own_meta_is_dropped() -> None:
    # Real: mypips.app/sandraperot (14/12/2026) serves an app shell whose only
    # text is mypips's own description of itself.
    html = (
        "<title>mypips</title>"
        '<meta name="description" content="mypips היא מערכת ניהול ההזמנות לעסקים">'
    )
    scan = read_html("https://mypips.app/sandraperot", html)
    assert scan.fields == {}
    # The same page on a host of its own keeps them.
    assert read_html("https://example.co.il/", html).value("name") == "mypips"


def test_import_payload_is_the_extension_v1_shape() -> None:
    scan = read_html("https://example.co.il/", _ld(MAGBENA_LD))
    payload = scan.as_import_payload()
    assert payload["v"] == 1
    assert payload["source"] == "website"
    assert payload["name"] == "מגבנא"
    assert payload["website"] == "https://example.co.il/"
    assert payload["photos"] == []  # MEH-297 decision 3: text only


# --- the address given ------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("priteva.co.il", "https://priteva.co.il"),
        ("http://www.magbena.co.il/#x", "https://www.magbena.co.il/"),
        ("https://mypips.app/sandraperot", "https://mypips.app/sandraperot"),
        ("not a url", None),
        ("ftp://x.co.il", None),
        ("localhost", None),
    ],
)
def test_normalize_url(raw: str, expected: str | None) -> None:
    assert normalize_url(raw) == expected


def test_scan_site_reports_why_nothing_was_read() -> None:
    def refuse(url: str) -> Page:
        raise FetchRefused("robots")

    scan = scan_site("example.co.il", fetch=refuse)
    assert (scan.ok, scan.reason, scan.fields) == (False, "robots", {})
    assert scan_site("nonsense", fetch=refuse).reason == "bad_url"


def test_scan_site_refuses_a_non_html_answer() -> None:
    def pdf(url: str) -> Page:
        return Page(url, 200, "application/pdf", b"%PDF-1.7")

    assert scan_site("example.co.il/menu.pdf", fetch=pdf).reason == "not_html"


# --- the SSRF guard (ADR-044 §6) -----------------------------------------------------


@pytest.mark.parametrize(
    ("url", "addresses", "reason"),
    [
        ("http://example.co.il/", [PUBLIC], "not_https"),
        ("https://user:pw@example.co.il/", [PUBLIC], "bad_url"),
        ("https://example.co.il:8443/", [PUBLIC], "bad_url"),
        ("https://example.co.il/", ["127.0.0.1"], "private_address"),
        ("https://example.co.il/", ["10.0.0.5"], "private_address"),
        ("https://example.co.il/", ["169.254.169.254"], "private_address"),
        ("https://example.co.il/", ["100.64.0.1"], "private_address"),
        ("https://example.co.il/", ["::1"], "private_address"),
        ("https://example.co.il/", ["::ffff:10.0.0.1"], "private_address"),
        ("https://example.co.il/", [PUBLIC, "192.168.1.1"], "private_address"),
        ("https://example.co.il/", [], "unresolvable"),
    ],
)
def test_check_url_refuses(url: str, addresses: list[str], reason: str) -> None:
    with pytest.raises(FetchRefused) as exc:
        check_url(url, _resolver({"example.co.il": addresses}))
    assert exc.value.reason == reason


def test_check_url_accepts_a_public_host() -> None:
    assert check_url("https://Example.co.il/x", _resolver({})) == (
        "example.co.il",
        PUBLIC,
    )


class _Site:
    """A fake web: path → (status, headers, body); records every request."""

    def __init__(self, routes: dict[str, tuple[int, dict[str, str], bytes]]) -> None:
        self.routes = routes
        self.requests: list[httpx.Request] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        key = f"{request.headers['host']}{request.url.path}"
        status, headers, body = self.routes.get(key, (404, {}, b""))
        # stream=, as a real transport answers: content= is read on creation.
        return httpx.Response(status, headers=headers, stream=httpx.ByteStream(body))

    def client(self) -> httpx.Client:
        return httpx.Client(
            transport=httpx.MockTransport(self.handler), follow_redirects=False
        )


HTML = {"content-type": "text/html; charset=utf-8"}


def test_fetch_connects_to_the_checked_address_with_the_sites_name() -> None:
    site = _Site({"example.co.il/": (200, HTML, b"<html></html>")})
    page = fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert page.status == 200
    last = site.requests[-1]
    assert last.url.host == PUBLIC  # DNS is not asked again on connect
    assert last.headers["host"] == "example.co.il"
    assert last.extensions["sni_hostname"] == "example.co.il"
    assert "MehamakorSiteScan" in last.headers["user-agent"]


def test_robots_txt_is_obeyed() -> None:
    site = _Site(
        {
            "example.co.il/robots.txt": (200, {}, b"User-agent: *\nDisallow: /shop"),
            "example.co.il/shop": (200, HTML, b"<html></html>"),
            "example.co.il/": (200, HTML, b"<html></html>"),
        }
    )
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/shop", _resolver({}), site.client)
    assert exc.value.reason == "robots"
    assert (
        fetch_page("https://example.co.il/", _resolver({}), site.client).status == 200
    )


def test_a_long_robots_txt_is_obeyed_and_not_kept() -> None:
    rules = b"User-agent: *\nDisallow: /shop\n" + b"Disallow: /x\n" * 5000
    site = _Site({"example.co.il/robots.txt": (200, {}, rules)})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/shop", _resolver({}), site.client)
    assert exc.value.reason == "robots"
    assert "example.co.il" not in outside_fetch._robots_cache


def test_robots_txt_server_error_means_do_not_crawl() -> None:
    site = _Site(
        {
            "example.co.il/robots.txt": (503, {}, b""),
            "example.co.il/": (200, HTML, b"<html></html>"),
        }
    )
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    # Not crawled (RFC 9309), and told as "the site did not answer".
    assert exc.value.reason == "unreachable"
    assert [r.url.path for r in site.requests] == ["/robots.txt"]


def test_a_redirect_to_a_private_address_is_refused() -> None:
    site = _Site(
        {
            "example.co.il/": (
                302,
                {"location": "https://internal.example.co.il/admin"},
                b"",
            )
        }
    )
    resolve = _resolver({"internal.example.co.il": ["10.1.2.3"]})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", resolve, site.client)
    assert exc.value.reason == "private_address"
    assert all(r.headers["host"] != "internal.example.co.il" for r in site.requests)


def test_a_redirect_to_http_is_refused() -> None:
    site = _Site({"example.co.il/": (301, {"location": "http://example.co.il/"}, b"")})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "not_https"


def test_a_redirect_to_www_is_followed() -> None:
    site = _Site(
        {
            "example.co.il/": (301, {"location": "https://www.example.co.il/"}, b""),
            "www.example.co.il/": (200, HTML, b"<html></html>"),
        }
    )
    page = fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert page.url == "https://www.example.co.il/"


def test_too_many_redirects() -> None:
    site = _Site({"example.co.il/": (302, {"location": "/"}, b"")})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "too_many_redirects"


def test_a_body_over_the_cap_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(outside_fetch, "MAX_BYTES", 100)
    site = _Site({"example.co.il/": (200, HTML, b"x" * 101)})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "too_large"


def test_a_compressed_body_is_unpacked_up_to_the_cap(monkeypatch: pytest.MonkeyPatch) -> None:
    """MEH-4891: we ask for plain text; a site that compresses anyway is read,
    and the cap counts what comes out."""
    zipped = {**HTML, "content-encoding": "gzip"}
    site = _Site({"example.co.il/": (200, zipped, gzip.compress(b"<title>x</title>"))})
    page = fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert page.body == b"<title>x</title>"

    monkeypatch.setattr(outside_fetch, "MAX_BYTES", 100)
    site = _Site({"example.co.il/": (200, zipped, gzip.compress(b"x" * 5000))})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "too_large"


_PAGE = b"<title>x</title>" + bytes(range(256)) * 8
_ZIPPED = [("gzip", gzip.compress(_PAGE)), ("deflate", zlib.compress(_PAGE))]


@pytest.mark.parametrize(("encoding", "zipped"), _ZIPPED, ids=["gzip", "deflate"])
def test_a_compressed_page_that_was_cut_short_is_refused(encoding: str, zipped: bytes) -> None:
    headers = {**HTML, "content-encoding": encoding}

    def read(body: bytes) -> bytes:
        site = _Site({"example.co.il/": (200, headers, body)})
        return fetch_page("https://example.co.il/", _resolver({}), site.client).body

    assert read(zipped) == _PAGE  # control: the whole page is read
    assert read(b"") == b""
    # Half of it, all but the closing checksum, all but its last byte, and only
    # the first byte.
    for cut in (len(zipped) // 2, len(zipped) - 8, len(zipped) - 1, 1):
        with pytest.raises(FetchRefused) as exc:
            read(zipped[:cut])
        assert exc.value.reason == "unreachable", cut


@pytest.mark.parametrize("encoding", ["br", "zstd", "gzip, gzip"])
def test_a_compression_we_did_not_ask_for_is_refused(encoding: str) -> None:
    site = _Site({"example.co.il/": (200, {**HTML, "content-encoding": encoding}, b"x")})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "unreachable"


def _local_answer(monkeypatch: pytest.MonkeyPatch, first: bytes, drip: bytes) -> str:
    """The refusal of a fetch with half a second to spend, from a real local
    server that sends `first` and then `drip` again and again, and closes. (The
    timeout of httpx is per read, and a stub transport has no socket.)"""
    server = socket.create_server(("127.0.0.1", 0))
    stop = threading.Event()

    def serve() -> None:
        conn, _ = server.accept()
        with conn:
            conn.sendall(first)
            for _ in range(60):  # ends by itself: a broken cutoff fails, not hangs
                if stop.wait(0.05):
                    return
                try:
                    conn.sendall(drip)
                except OSError:
                    return
            conn.sendall(b"\r\n")

    threading.Thread(target=serve, daemon=True).start()
    port = server.getsockname()[1]
    monkeypatch.setattr(outside_fetch, "_pinned_url", lambda url, address: f"http://127.0.0.1:{port}/")
    try:
        with outside_fetch._default_client() as client, pytest.raises(FetchRefused) as exc:
            outside_fetch._get_once(
                client, "https://example.co.il/", ("example.co.il", "127.0.0.1"), 1000, outside_fetch._Deadline(0.5)
            )
        return exc.value.reason
    finally:
        stop.set()
        server.close()


def test_slow_headers_end_at_the_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    """MEH-4891: the deadline holds while the headers are still arriving."""
    assert _local_answer(monkeypatch, b"HTTP/1.1 200 OK\r\n", b"x-a: 1\r\n") == "timeout"


def test_a_body_that_stalls_is_not_taken_for_a_whole_page(monkeypatch: pytest.MonkeyPatch) -> None:
    """MEH-4891: what arrived before the deadline is half a page, not the page."""
    first = b"HTTP/1.1 200 OK\r\nconnection: close\r\n\r\nUser-agent: *\n"
    assert _local_answer(monkeypatch, first, b"") == "timeout"


@pytest.mark.parametrize("charset", ["punycode", "unicode_escape", "utf-7", "nonsense"])
def test_a_charset_no_page_is_written_in_is_read_as_utf8(charset: str) -> None:
    page = Page("https://example.co.il/", 200, f"text/html; charset={charset}", b"abc\\u05d0+BdA-")
    assert site_scan._decode_page(page) == "abc\\u05d0+BdA-"


@pytest.mark.parametrize("charset", ["windows-1255", "ISO-8859-8", "UTF-8"])
def test_hebrew_charsets_are_read(charset: str) -> None:
    page = Page("https://example.co.il/", 200, f"text/html; charset={charset}", "דבש".encode(charset))
    assert site_scan._decode_page(page) == "דבש"


def test_an_error_status_is_refused_with_its_code() -> None:
    site = _Site({})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/gone", _resolver({}), site.client)
    assert exc.value.reason == "http_404"


def test_requests_to_one_host_wait_their_turn(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(outside_fetch, "HOST_INTERVAL_S", 3.0)
    waits: list[float] = []
    outside_fetch._wait_turn("a.co.il", waits.append)
    outside_fetch._wait_turn("a.co.il", waits.append)
    outside_fetch._wait_turn("b.co.il", waits.append)
    assert len(waits) == 1 and 2.5 < waits[0] <= 3.0


def test_scan_site_end_to_end_through_the_guard() -> None:
    body = f"<html><head>{_ld(MAGBENA_LD)}</head></html>".encode()
    site = _Site({"example.co.il/": (200, HTML, body)})

    def fetch(url: str) -> Page:
        return fetch_page(url, _resolver({}), site.client)

    scan = scan_site("example.co.il", fetch=fetch)
    assert scan.ok and scan.value("name") == "מגבנא"


def test_a_social_name_elsewhere_in_a_link_is_not_that_social_account() -> None:
    # CodeQL py/incomplete-url-substring-sanitization: hosts match exactly.
    html = (
        '<a href="https://evil.example/?u=instagram.com/fake">x</a>'
        '<a href="https://notfacebook.com/page">y</a>'
        '<a href="https://example.co.il/chat.whatsapp.com/abc">z</a>'
        '<a href="https://m.facebook.com/realpage">f</a>'
    )
    scan = read_html("https://example.co.il/", html)
    assert scan.value("instagram") is None
    assert scan.value("whatsapp_group") is None
    assert scan.value("facebook") == "https://m.facebook.com/realpage"


# --- the Fable review of 14/12 -------------------------------------------------


@pytest.mark.parametrize(
    "raw",
    [
        "https://[::1",
        "example.co.il:99999",
        "example.co.il:abc",
        "https://example.co.il:0x1",
    ],
)
def test_a_broken_address_is_bad_url_not_an_exception(raw: str) -> None:
    scan = scan_site(raw, fetch=lambda url: pytest.fail("must not fetch"))
    assert (scan.ok, scan.reason) == (False, "bad_url")


@pytest.mark.parametrize("url", ["https://[::1", "https://example.co.il:99999/"])
def test_check_url_refuses_an_unparsable_address(url: str) -> None:
    with pytest.raises(FetchRefused) as exc:
        check_url(url, _resolver({}))
    assert exc.value.reason == "bad_url"


def test_a_hebrew_domain_is_fetched_by_its_xn_name() -> None:
    xn = "דוגמה.co.il".encode("idna").decode()
    site = _Site({f"{xn}/": (200, HTML, b"<html></html>")})
    page = fetch_page("https://דוגמה.co.il/", _resolver({}), site.client)
    assert page.status == 200
    assert site.requests[-1].headers["host"] == xn
    assert site.requests[-1].extensions["sni_hostname"] == xn


def test_a_redirect_to_an_unparsable_location_is_bad_url() -> None:
    site = _Site({"example.co.il/": (302, {"location": "https://[bad"}, b"")})
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "bad_url"


def test_deeply_nested_json_ld_is_skipped_not_raised() -> None:
    html = (
        f'<script type="application/ld+json">{"[" * 200_000}</script><title>t</title>'
    )
    scan = read_html("https://example.co.il/", html)
    assert scan.value("name") == "t"


def test_an_unexpected_error_comes_back_as_ok_false() -> None:
    def fetch(url: str) -> Page:
        raise KeyError("boom")

    scan = scan_site("example.co.il", fetch=fetch)
    assert (scan.ok, scan.reason) == (False, "error")


@pytest.mark.parametrize(
    "address", ["::127.0.0.1", "::a00:1", "64:ff9b::7f00:1", "64:ff9b::a9fe:a9fe"]
)
def test_ipv6_forms_that_carry_a_private_ipv4_are_refused(address: str) -> None:
    with pytest.raises(FetchRefused) as exc:
        check_url("https://example.co.il/", _resolver({"example.co.il": [address]}))
    assert exc.value.reason == "private_address"


def test_a_slow_body_stops_at_the_deadline(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = [0.0]
    monkeypatch.setattr(outside_fetch.time, "monotonic", lambda: clock[0])

    class Drip(httpx.SyncByteStream):
        def __iter__(self):
            for _ in range(100):
                clock[0] += 1.0  # each chunk takes a second
                yield b"<"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/robots.txt":
            return httpx.Response(404, stream=httpx.ByteStream(b""))
        return httpx.Response(200, headers=HTML, stream=Drip())

    def client() -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(handler))

    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), client)
    assert exc.value.reason == "timeout"
    assert clock[0] <= outside_fetch.TOTAL_S + 1


def test_a_long_queue_for_one_host_is_busy_not_a_long_sleep(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(outside_fetch, "HOST_INTERVAL_S", 3.0)
    deadline = outside_fetch._Deadline(5.0)
    waits: list[float] = []
    outside_fetch._wait_turn("a.co.il", waits.append, deadline)
    outside_fetch._wait_turn("a.co.il", waits.append, deadline)  # waits 3 s
    with pytest.raises(FetchRefused) as exc:
        outside_fetch._wait_turn("a.co.il", waits.append, deadline)  # would be 6 s
    assert exc.value.reason == "busy"
    assert len(waits) == 1


def test_robots_of_a_private_address_says_private_not_robots() -> None:
    site = _Site({})
    with pytest.raises(FetchRefused) as exc:
        fetch_page(
            "https://example.co.il/",
            _resolver({"example.co.il": ["10.0.0.1"]}),
            site.client,
        )
    assert exc.value.reason == "private_address"
    assert outside_fetch._robots_cache == {}


def test_an_unreachable_robots_txt_blocks_for_minutes_not_hours() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    def client() -> httpx.Client:
        return httpx.Client(transport=httpx.MockTransport(handler))

    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), client)
    assert exc.value.reason == "unreachable"
    until, _, answered = outside_fetch._robots_cache["example.co.il"]
    assert answered is False
    left = until - outside_fetch.time.monotonic()
    assert 0 < left <= outside_fetch.ROBOTS_FAIL_CACHE_S


def test_robots_txt_of_the_redirect_target_is_obeyed_too() -> None:
    site = _Site(
        {
            "example.co.il/robots.txt": (404, {}, b""),
            "example.co.il/": (301, {"location": "https://www.example.co.il/"}, b""),
            "www.example.co.il/robots.txt": (200, {}, b"User-agent: *\nDisallow: /"),
            "www.example.co.il/": (200, HTML, b"<html></html>"),
        }
    )
    with pytest.raises(FetchRefused) as exc:
        fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert exc.value.reason == "robots"
    assert not any(
        r.headers["host"] == "www.example.co.il" and r.url.path == "/"
        for r in site.requests
    )


def test_every_request_closes_its_connection() -> None:
    site = _Site({"example.co.il/": (200, HTML, b"<html></html>")})
    fetch_page("https://example.co.il/", _resolver({}), site.client)
    assert all(r.headers["connection"] == "close" for r in site.requests)


def test_the_default_client_ignores_proxy_settings_from_the_environment() -> None:
    with outside_fetch._default_client() as client:
        assert client._trust_env is False


def test_json_ld_with_a_charset_parameter_is_read() -> None:
    html = '<script type="application/ld+json; charset=utf-8">{"@type": "Bakery", "name": "x"}</script>'
    assert read_html("https://example.co.il/", html).value("name") == "x"


def test_a_social_link_with_a_port_is_not_a_profile() -> None:
    scan = read_html(
        "https://example.co.il/", '<a href="https://instagram.com:abc/x">i</a>'
    )
    assert scan.value("instagram") is None


def test_a_price_that_is_not_a_number_or_text_is_skipped() -> None:
    node = {
        "@type": "Product",
        "name": "לחם",
        "offers": {"@type": "Offer", "price": {"a": [1, 2]}, "priceCurrency": "ILS"},
    }
    products = read_html("https://example.co.il/", _ld(node)).value("products")
    assert products == [{"name": "לחם"}]


def test_a_facebook_profile_link_keeps_its_id():
    # The shape of pri-teva's Mehamakor page footer (14/12/2026).
    page = '<a href="https://www.facebook.com/profile.php?id=100089277675927">f</a>'
    scan = read_html("https://example.co.il/", page)
    assert scan.value("facebook") == (
        "https://www.facebook.com/profile.php?id=100089277675927"
    )
