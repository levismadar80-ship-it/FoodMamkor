# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-297 PR)
"""
Module:   outside_fetch
Purpose:  Fetch one page of a site we do not run, safely: the shared SSRF
          guard of ADR-044 §6 (https only, every address the host resolves to
          must be public, every redirect re-checked, 5 MB, 10 s a read and
          20 s in all), the robots.txt of every host on the way obeyed, and
          at most one request to a host every few seconds.
Touches:  the network (DNS and HTTPS to the named host only). No DB, no disk.
Does NOT: parse the page (services/site_scan.py reads it); keep the body
          past the call; send cookies or credentials; follow a redirect to
          http or to a private address.
Related:  docs/decisions/ADR-044-catalog-sync-open-api.md §6 (the guard's
          rules) · services/oauth_clients.py:284 (`_fetch_cimd`, the same
          stream-with-a-cap shape for an allowlisted host) ·
          services/kashrut_cert_reader.py:118.
History:  MEH-297 (creation, 14/12/2026: the website scan, Sapir's go;
          the same day, the Fable review: one deadline for the whole fetch,
          robots.txt per hop, Hebrew host names, NAT64 refused).
"""

from __future__ import annotations

import ipaddress
import socket
import threading
import time
import urllib.robotparser
from collections.abc import Callable
from dataclasses import dataclass
from urllib.parse import SplitResult, urljoin, urlsplit

import httpx

from app.market import MARKET

# MEH-297: the limits ADR-044 §6 names for every outside fetch.
MAX_BYTES = 5 * 1024 * 1024
TIMEOUT_S = 10.0
MAX_REDIRECTS = 3
# One request to a host at most this often, from this process.
HOST_INTERVAL_S = 3.0
ROBOTS_CACHE_S = 6 * 3600
ROBOTS_FAIL_CACHE_S = 5 * 60
# Every step of one fetch together: robots.txt, the hops, the body.
TOTAL_S = 20.0
MAX_ROBOTS_BYTES = 512 * 1024
ROBOTS_CACHE_HOSTS = 500
ROBOTS_CACHE_CHARS = 32 * 1024  # what is kept; a longer file is still obeyed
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
    robots · too_many_redirects · too_large · unreachable · timeout ·
    busy (the host's queue is longer than the time left) · http_<code>."""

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

# Guard refusals that say something about the address, not the site's mood:
# a robots.txt fetch that hits one of these refuses the page for the same
# reason instead of caching "disallow" (Fable review 14/12, finding 3).
_PASS_THROUGH = {"not_https", "bad_url", "private_address", "timeout", "busy"}

# IPv6 ranges that carry an IPv4 address and pass is_global on Python 3.12:
# IPv4-compatible (::a.b.c.d) and NAT64 (RFC 6052 / 8215).
_EMBEDDED_V4 = (
    ipaddress.ip_network("::/96"),
    ipaddress.ip_network("64:ff9b::/96"),
    ipaddress.ip_network("64:ff9b:1::/48"),
)


class _Deadline:
    """One clock for the whole fetch: robots.txt, every redirect hop, the
    wait for the host's turn and the body (ADR-044 §6: "10 s" is per read,
    TOTAL_S in all; httpx's timeout alone is per phase)."""

    def __init__(self, seconds: float) -> None:
        self.end = time.monotonic() + seconds

    def left(self) -> float:
        return self.end - time.monotonic()

    def check(self) -> None:
        if self.left() <= 0:
            raise FetchRefused("timeout")


def _resolve(host: str, port: int) -> list[str]:
    infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    return sorted({str(info[4][0]) for info in infos})


def _is_public_address(address: str) -> bool:
    ip = ipaddress.ip_address(address)
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped:
            ip = ip.ipv4_mapped
        elif any(ip in net for net in _EMBEDDED_V4):
            return False
    # is_global is False for private, loopback, link-local (169.254 = cloud
    # metadata), shared CGNAT, reserved, multicast and unspecified ranges.
    return ip.is_global and not ip.is_multicast


def _parse_url(url: str) -> SplitResult:
    try:
        return urlsplit(url)
    except ValueError:  # "https://[::1" and the like
        raise FetchRefused("bad_url") from None


def _ascii_host(parts: SplitResult) -> str:
    """The host in the form DNS, TLS and the Host header use: a Hebrew name
    («דוגמה.co.il») becomes its xn-- form."""
    try:
        host = (parts.hostname or "").rstrip(".").lower()
        port = parts.port  # ValueError for ":99999" or ":abc"
    except ValueError:
        raise FetchRefused("bad_url") from None
    if not host or parts.username or parts.password or port not in (None, 443):
        raise FetchRefused("bad_url")
    try:
        return host.encode("idna").decode("ascii")
    except UnicodeError:
        raise FetchRefused("bad_url") from None


def check_url(url: str, resolve: Resolver = _resolve) -> tuple[str, str]:
    """(host, the one public address to connect to), or FetchRefused.

    Every address the host resolves to must be public: a name that answers
    with one public and one private address is refused, so a second lookup
    cannot land on the private one."""
    parts = _parse_url(url)
    if parts.scheme != "https":
        raise FetchRefused("not_https")
    host = _ascii_host(parts)
    try:
        addresses = resolve(host, 443)
    except (OSError, UnicodeError):
        raise FetchRefused("unresolvable") from None
    if not addresses:
        raise FetchRefused("unresolvable")
    try:
        public = all(_is_public_address(a) for a in addresses)
    except ValueError:
        raise FetchRefused("unresolvable") from None
    if not public:
        raise FetchRefused("private_address")
    return host, addresses[0]


# --- one request to a host at a time, a few seconds apart -------------------

_host_lock = threading.Lock()
_host_next: dict[str, float] = {}


def _wait_turn(
    host: str,
    sleep: Callable[[float], None] = time.sleep,
    deadline: _Deadline | None = None,
) -> None:
    """Blocks the calling thread: call it from a worker or a sync route,
    never from an async one."""
    with _host_lock:
        now = time.monotonic()
        turn = max(now, _host_next.get(host, 0.0))
        if deadline is not None and turn - now >= deadline.left():
            # The queue for this host is longer than the time left: say so
            # now instead of holding the thread past the deadline.
            raise FetchRefused("busy")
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


def _get_once(
    client: httpx.Client,
    url: str,
    target: tuple[str, str],
    max_bytes: int,
    deadline: _Deadline,
) -> Page:
    """One GET to the checked address, TLS and Host for the URL's own name:
    the certificate is checked against the name, and DNS is not asked again
    between the check and the connection (no rebinding)."""
    host, address = target
    request = client.build_request(
        "GET",
        _pinned_url(url, address),
        # Connection: close, so a later hop to another name on the same
        # address opens its own TLS session for its own name.
        headers={**_HEADERS, "host": host, "connection": "close"},
        extensions={"sni_hostname": host},
        timeout=httpx.Timeout(max(0.1, min(TIMEOUT_S, deadline.left()))),
    )
    response = client.send(request, stream=True)
    try:
        if response.status_code in _REDIRECT_CODES:
            location = response.headers.get("location", "")
            try:
                target_url = urljoin(url, location)
            except ValueError:
                raise FetchRefused("bad_url") from None
            return Page(target_url, response.status_code, "", b"")
        body = bytearray()
        for chunk in response.iter_bytes():
            body.extend(chunk)
            if len(body) > max_bytes:
                raise FetchRefused("too_large")
            deadline.check()  # a body sent one byte at a time stops here
        content_type = response.headers.get("content-type", "")
        return Page(url, response.status_code, content_type, bytes(body))
    finally:
        response.close()


def _default_client() -> httpx.Client:
    # trust_env=False: an HTTPS_PROXY in the environment must not carry the
    # pinned request somewhere else.
    return httpx.Client(timeout=TIMEOUT_S, follow_redirects=False, trust_env=False)


ClientFactory = Callable[[], httpx.Client]


@dataclass(frozen=True)
class _Net:
    """How one fetch reaches the network: DNS and the HTTP client (both
    swapped in tests)."""

    resolve: Resolver
    client_factory: ClientFactory


def _fetch_raw(
    url: str,
    net: _Net,
    max_bytes: int,
    deadline: _Deadline,
    obey_robots: bool,
) -> Page:
    with net.client_factory() as client:
        for _ in range(MAX_REDIRECTS + 1):
            deadline.check()
            target = check_url(url, net.resolve)
            if obey_robots:
                # Per hop: example.co.il → www.example.co.il reads the
                # robots.txt of www too (Fable review 14/12, finding 4).
                robots, answered = _robots_for(target[0], net, deadline)
                if not robots.can_fetch(ROBOTS_AGENT, url):
                    # A robots.txt that could not be read blocks the page too
                    # (RFC 9309), but the admin is told the site did not
                    # answer, not that it asked not to be read.
                    raise FetchRefused("robots" if answered else "unreachable")
            _wait_turn(target[0], deadline=deadline)
            try:
                page = _get_once(client, url, target, max_bytes, deadline)
            except httpx.TimeoutException:
                raise FetchRefused("timeout") from None
            except httpx.HTTPError:
                raise FetchRefused("unreachable") from None
            if page.status not in _REDIRECT_CODES:
                return page
            url = page.url  # re-checked at the top of the loop
    raise FetchRefused("too_many_redirects")


# --- robots.txt (RFC 9309) --------------------------------------------------

# host -> (valid until, rules, whether the site answered with a robots.txt)
_robots_cache: dict[str, tuple[float, urllib.robotparser.RobotFileParser, bool]] = {}


def _robots_for(
    host: str,
    net: _Net,
    deadline: _Deadline,
) -> tuple[urllib.robotparser.RobotFileParser, bool]:
    """The host's rules, and False when the site did not answer (no
    robots.txt read, or a 5xx): then everything is disallowed."""
    cached = _robots_cache.get(host)
    if cached and time.monotonic() < cached[0]:
        return cached[1], cached[2]
    parser = urllib.robotparser.RobotFileParser()
    keep = ROBOTS_CACHE_S
    try:
        page = _fetch_raw(
            f"https://{host}/robots.txt",
            net,
            MAX_ROBOTS_BYTES,
            deadline,
            obey_robots=False,
        )
        status = page.status
        text = page.body.decode("utf-8", "replace")
    except FetchRefused as exc:
        if exc.reason in _PASS_THROUGH:
            raise
        # RFC 9309 §2.3.1.4: robots.txt unreachable → assume complete
        # disallow. Kept for minutes, so one DNS blip does not block the
        # host for hours.
        status, text, keep = 503, "", ROBOTS_FAIL_CACHE_S
    if 400 <= status < 500:
        parser.parse([])  # §2.3.1.3: "unavailable" → no rules, all allowed
    elif status >= 500:
        parser.parse(["User-agent: *", "Disallow: /"])
        keep = min(keep, ROBOTS_FAIL_CACHE_S)
    else:
        parser.parse(text.splitlines())
    answered = status < 500
    if len(_robots_cache) >= ROBOTS_CACHE_HOSTS:
        _robots_cache.clear()
    # A long file is read again next time: kept, a few of them fill the memory.
    if len(text) <= ROBOTS_CACHE_CHARS:
        _robots_cache[host] = (time.monotonic() + keep, parser, answered)
    return parser, answered


def fetch_page(
    url: str,
    resolve: Resolver = _resolve,
    client_factory: ClientFactory = _default_client,
) -> Page:
    """The page at `url` (https only), or FetchRefused.

    robots.txt of every host on the way is read first and obeyed. A non-2xx
    answer is refused as `http_<code>`. The whole fetch, redirects and
    robots.txt included, ends within TOTAL_S."""
    deadline = _Deadline(TOTAL_S)
    page = _fetch_raw(
        url, _Net(resolve, client_factory), MAX_BYTES, deadline, obey_robots=True
    )
    if not 200 <= page.status < 300:
        raise FetchRefused(f"http_{page.status}")
    return page
