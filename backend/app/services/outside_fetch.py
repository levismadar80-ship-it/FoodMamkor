# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   outside_fetch
Purpose:  Fetch one page of a site we do not run, safely: the shared SSRF
          guard of ADR-044 §6 (https only, every address the host resolves to
          must be public, every redirect re-checked, 5 MB and 10 s), the
          site's robots.txt obeyed, and at most one request to a host every
          few seconds.
Touches:  the network (DNS and HTTPS to the named host only). No DB, no disk.
Does NOT: parse the page (services/site_scan.py reads it); keep the body
          past the call; send cookies or credentials; follow a redirect to
          http or to a private address.
Related:  docs/decisions/ADR-044-catalog-sync-open-api.md §6 (the guard's
          rules) · services/oauth_clients.py:284 (`_fetch_cimd`, the same
          stream-with-a-cap shape for an allowlisted host) ·
          services/kashrut_cert_reader.py:118.
History:  MEH-297 (creation, 14/12/2026: the website scan, Sapir's go).
"""

from __future__ import annotations

import ipaddress
import socket
import threading
import time
import urllib.robotparser
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import urljoin, urlsplit

import httpx

from app.market import MARKET

# MEH-297: the limits ADR-044 §6 names for every outside fetch.
MAX_BYTES = 5 * 1024 * 1024
TIMEOUT_S = 10.0
MAX_REDIRECTS = 3
# One request to a host at most this often, from this process.
HOST_INTERVAL_S = 3.0
ROBOTS_CACHE_S = 6 * 3600
MAX_ROBOTS_BYTES = 512 * 1024
USER_AGENT = f"MehamakorSiteScan/1.0 (+https://{MARKET.site_domain})"
# The token robots.txt rules are matched against.
ROBOTS_AGENT = "MehamakorSiteScan"

_REDIRECT_CODES = {301, 302, 303, 307, 308}
# Sent on every request, whatever client is used.
_HEADERS = {
    "user-agent": USER_AGENT,
    "accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
    "accept-language": "he,en;q=0.8",
}


class FetchRefused(Exception):
    """The guard said no, or the site could not be read. `reason` is a short
    machine word: not_https · bad_url · private_address · unresolvable ·
    robots · too_many_redirects · too_large · unreachable · http_<code>."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Page:
    url: str  # where the page was read, after redirects
    status: int
    content_type: str
    body: bytes


Resolver = Callable[[str, int], list[str]]


def _resolve(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return sorted({str(info[4][0]) for info in infos})


def _is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        ip = ip.ipv4_mapped
    # is_global is False for private, loopback, link-local (169.254 = cloud
    # metadata), shared CGNAT, reserved, multicast and unspecified ranges.
    return ip.is_global and not ip.is_multicast


def check_url(url: str, resolve: Resolver = _resolve) -> tuple[str, str]:
    """(host, the one public address to connect to), or FetchRefused.

    Every address the host resolves to must be public: a name that answers
    with one public and one private address is refused, so a second lookup
    cannot land on the private one."""
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise FetchRefused("not_https")
    host = (parts.hostname or "").rstrip(".").lower()
    if not host or parts.username or parts.password:
        raise FetchRefused("bad_url")
    if parts.port not in (None, 443):
        raise FetchRefused("bad_url")
    try:
        addresses = resolve(host, 443)
    except (OSError, UnicodeError):
        raise FetchRefused("unresolvable")
    if not addresses:
        raise FetchRefused("unresolvable")
    if not all(_is_public_address(a) for a in addresses):
        raise FetchRefused("private_address")
    return host, addresses[0]


# --- one request to a host at a time, a few seconds apart -------------------

_host_lock = threading.Lock()
_host_next: dict[str, float] = {}


def _wait_turn(host: str, sleep: Callable[[float], None] = time.sleep) -> None:
    with _host_lock:
        now = time.monotonic()
        turn = max(now, _host_next.get(host, 0.0))
        _host_next[host] = turn + HOST_INTERVAL_S
        if len(_host_next) > 10_000:
            _host_next.clear()
    if turn > now:
        sleep(turn - now)


# --- the request itself, pinned to the checked address ----------------------


def _pinned_url(url: str, address: str) -> str:
    parts = urlsplit(url)
    ip = ipaddress.ip_address(address)
    netloc = f"[{address}]" if ip.version == 6 else address
    return parts._replace(netloc=netloc).geturl()


def _get_once(client: httpx.Client, url: str, address: str, max_bytes: int) -> Page:
    """One GET to `address`, TLS and Host for the URL's own name: the
    certificate is checked against the name, and DNS is not asked again
    between the check and the connection (no rebinding)."""
    host = urlsplit(url).hostname or ""
    request = client.build_request(
        "GET",
        _pinned_url(url, address),
        headers={**_HEADERS, "host": host},
        extensions={"sni_hostname": host},
    )
    response = client.send(request, stream=True)
    try:
        if response.status_code in _REDIRECT_CODES:
            location = response.headers.get("location", "")
            return Page(urljoin(url, location), response.status_code, "", b"")
        body = bytearray()
        for chunk in response.iter_bytes():
            body.extend(chunk)
            if len(body) > max_bytes:
                raise FetchRefused("too_large")
        content_type = response.headers.get("content-type", "")
        return Page(url, response.status_code, content_type, bytes(body))
    finally:
        response.close()


def _default_client() -> httpx.Client:
    return httpx.Client(timeout=TIMEOUT_S, follow_redirects=False)


def _fetch_raw(
    url: str,
    resolve: Resolver,
    max_bytes: int,
    client_factory: Callable[[], httpx.Client],
) -> Page:
    with client_factory() as client:
        for _ in range(MAX_REDIRECTS + 1):
            host, address = check_url(url, resolve)
            _wait_turn(host)
            try:
                page = _get_once(client, url, address, max_bytes)
            except httpx.HTTPError:
                raise FetchRefused("unreachable")
            if page.status not in _REDIRECT_CODES:
                return page
            url = page.url  # re-checked at the top of the loop
    raise FetchRefused("too_many_redirects")


# --- robots.txt (RFC 9309) --------------------------------------------------

_robots_cache: dict[str, tuple[float, urllib.robotparser.RobotFileParser]] = {}


def _robots_for(
    origin: str,
    resolve: Resolver,
    client_factory: Callable[[], httpx.Client],
) -> urllib.robotparser.RobotFileParser:
    cached = _robots_cache.get(origin)
    if cached and time.monotonic() - cached[0] < ROBOTS_CACHE_S:
        return cached[1]
    parser = urllib.robotparser.RobotFileParser()
    try:
        page = _fetch_raw(
            origin + "/robots.txt", resolve, MAX_ROBOTS_BYTES, client_factory
        )
        status = page.status
        text = page.body.decode("utf-8", "replace")
    except FetchRefused:
        # RFC 9309 §2.3.1.4: robots.txt unreachable → assume complete disallow.
        status, text = 503, ""
    if 400 <= status < 500:
        parser.parse([])  # §2.3.1.3: "unavailable" → no rules, all allowed
    elif status >= 500:
        parser.parse(["User-agent: *", "Disallow: /"])
    else:
        parser.parse(text.splitlines())
    if len(_robots_cache) > 1000:
        _robots_cache.clear()
    _robots_cache[origin] = (time.monotonic(), parser)
    return parser


def fetch_page(
    url: str,
    resolve: Resolver = _resolve,
    client_factory: Callable[[], httpx.Client] = _default_client,
) -> Page:
    """The page at `url` (https only), or FetchRefused.

    robots.txt of the site is read first and obeyed. A non-2xx answer is
    refused as `http_<code>`."""
    parts = urlsplit(url)
    if parts.scheme != "https":
        raise FetchRefused("not_https")
    origin = f"https://{parts.netloc}"
    robots = _robots_for(origin, resolve, client_factory)
    if not robots.can_fetch(ROBOTS_AGENT, url):
        raise FetchRefused("robots")
    page = _fetch_raw(url, resolve, MAX_BYTES, client_factory)
    if not 200 <= page.status < 300:
        raise FetchRefused(f"http_{page.status}")
    return page
