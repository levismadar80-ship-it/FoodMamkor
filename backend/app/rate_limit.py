"""Shared rate limiter instance used across all routers.

SECURITY FIX #2 (docs/SECURITY.md): brute-force protection via slowapi.
Limits are applied per-real-client-IP. The limiter is registered on
the FastAPI app in `middleware.py:207-208` (`app.state.limiter = limiter`
+ `add_exception_handler(RateLimitExceeded, …)`), with `SlowAPIMiddleware`
installed at `:182`. _(This said "main.py" until MEH-1979 — measured wrong:
`main.py` is 16 lines and contains no reference to the limiter at all, so a
reader following it found nothing.)_ Each router that wants to protect an endpoint
imports `limiter` from here and adds
`@limiter.limit("N/timeframe")` under the `@router.post(...)`.

Decorated endpoints MUST accept `request: Request` as the first
parameter — slowapi reads it via introspection.

---

MEH-256 — real client IP behind Railway's proxy (resolved).

`slowapi.util.get_remote_address` reads `request.client.host`, which
on Railway is the edge-proxy IP (`100.64.0.X` CGN range). Keying on
that collapses the entire internet into one rate-limit bucket.

Empirical investigation (PR #293 debug probe, captured 2026-04-22)
showed Railway's edge reliably sets `X-Real-IP` from its OWN view of
the TCP peer — unspoofable because Railway overwrites whatever the
client sends in that slot. `X-Forwarded-For` has the real client at
index `-2` (rightmost is Railway's internal proxy, which varies per
pod: `167.82.233.*`, `140.248.75.*`, `100.64.0.*`).

Key-resolution priority when `TRUSTED_PROXY` is enabled:
  1. `X-Real-IP` header — primary, unspoofable (Railway edge)
  2. `X-Forwarded-For[-2]` — defensive fallback when ≥2 entries
     (skip single-entry XFF: that's just what the client sent)
  3. `get_remote_address(request)` — last resort

When `TRUSTED_PROXY` is not set, headers are client-controlled and
must be ignored — falls straight through to `get_remote_address`.

---

MEH-2298 — browser traffic arrives through Vercel, not directly.

`frontend/next.config.js` rewrites `/api/:path*` to the backend from the
Vercel edge, so for a real visitor the TCP peer Railway sees is a Vercel
egress IP. If Railway's edge keys `X-Real-IP` on that peer, every visitor
shares a handful of buckets. That was never measured (MEH-256's probe does
not record whether it went through Vercel), so this does not assume it.

Instead, an opt-in trusted channel that wins over everything above when —
and only when — it is authenticated:
  0. `X-Edge-Client-IP`, set by `frontend/middleware.js` from Vercel's own
     `x-real-ip` (which Vercel overwrites on ingress — documented, not
     measured here), accepted only when `X-Edge-Secret` equals
     `EDGE_PROXY_SECRET` (constant-time compare) and the value parses as
     an IP address.
A caller hitting Railway directly does not have the secret and falls
through to steps 1–3 unchanged. With `EDGE_PROXY_SECRET` unset (the
default) step 0 is skipped entirely, so this ships inert.

---

The site's own server (MEH-4467, 25/12/2026). A page Vercel renders reads this
API from one or two Vercel IPs, so every visitor's page shared ONE visitor's
budget: a walk over the sitemap used up `/producers` 120/minute and the region,
category and holiday pages answered 500. `frontend/lib/site-server-headers.js`
marks those reads with the edge secret and `X-Edge-Caller: site-server`, and a
public read opts in with `key_func=public_read_key`, which spreads them over
SITE_SERVER_SHARDS buckets. Still a ceiling, and nobody without the secret, nor
a visitor whose call the middleware stamped, can reach it.

`TRUSTED_PROXY` must be set to `1` / `true` / `yes` / `on` (case
insensitive). Configure on Railway staging + production; leave unset
for local dev and any directly-exposed deploy.
"""

import hmac
import ipaddress
import json
import math
import os
import random
import time

import structlog
from fastapi import Request, Response
from limits import parse as parse_limit
from pydantic import validate_email
from slowapi import Limiter
from slowapi.util import get_remote_address

from app import rate_limit_storage  # noqa: F401 - registers safememory://

logger = structlog.get_logger("mehamakor.rate_limit")

_TRUTHY = frozenset({"1", "true", "yes", "on"})

# SEN-004 (MEH-775): slowapi SKIPS a limit when key_func returns a falsy
# value, so an empty per-email key left auth routes unprotected. Key-less
# requests bucket here together instead — never an empty key.
NO_EMAIL_BUCKET = "__no_email__"


def _trusted_proxy_enabled() -> bool:
    return os.getenv("TRUSTED_PROXY", "0").strip().lower() in _TRUTHY


# MEH-2298: the edge channel. A secret shorter than this is treated as unset —
# a guessable value would turn the header into a spoofing switch.
EDGE_SECRET_MIN_LEN = 32
EDGE_SECRET_HEADER = "x-edge-secret"
EDGE_CLIENT_IP_HEADER = "x-edge-client-ip"
EDGE_CALLER_HEADER = "x-edge-caller"
SITE_SERVER_CALLER = "site-server"
# The site's server gets this many times one visitor's budget on a public read.
# Measured 25/12: a sitemap walk asked for some 280 reads a minute on all routes.
SITE_SERVER_SHARDS = 10


def _has_edge_secret(request: Request) -> bool:
    """The request carries our own EDGE_PROXY_SECRET (constant-time compare)."""
    expected = os.getenv("EDGE_PROXY_SECRET", "").strip()
    if len(expected) < EDGE_SECRET_MIN_LEN:
        return False
    sent = request.headers.get(EDGE_SECRET_HEADER, "")
    return hmac.compare_digest(sent.encode(), expected.encode())


def _edge_client_ip(request: Request) -> str | None:
    """The visitor IP forwarded by our own Vercel middleware, or None.

    Accepted only with a matching shared secret and a value that parses as
    an IP. Any other request — no secret configured, a direct caller, a
    wrong or missing header, garbage in the IP slot — returns None and the
    caller falls through to the pre-MEH-2298 order.
    """
    # DO NOT accept X-Edge-Client-IP without the secret check — it is a
    # client-writable header on any request that does not pass through Vercel.
    if not _has_edge_secret(request):
        return None
    raw = request.headers.get(EDGE_CLIENT_IP_HEADER, "").strip()
    try:
        return str(ipaddress.ip_address(raw))
    except ValueError:
        return None


def resolve_client_ip(request: Request) -> tuple[str, str]:
    """(ip, source) — source is one of edge / real-ip / xff / peer.

    The source label is what `X-Client-IP-Source` reports (middleware.py),
    so the resolution path can be checked from a browser without logs.
    """
    edge_ip = _edge_client_ip(request)
    if edge_ip:
        return edge_ip, "edge"

    if _trusted_proxy_enabled():
        # Primary: X-Real-IP, set by Railway's edge from its own
        # TCP-peer view of the caller. Overwritten on ingress, so the
        # client cannot spoof this value.
        real_ip = request.headers.get("x-real-ip", "").strip()
        if real_ip:
            return real_ip, "real-ip"

        # Defensive fallback: X-Forwarded-For[-2]. Rightmost entry
        # is always Railway's internal proxy; the real client is the
        # entry immediately before it. Only trust when there are at
        # least 2 entries — a 1-entry XFF is just whatever the client
        # sent in the request, i.e. spoofable.
        xff = request.headers.get("x-forwarded-for", "")
        entries = [e.strip() for e in xff.split(",") if e.strip()]
        if len(entries) >= 2:
            return entries[-2], "xff"

    return get_remote_address(request), "peer"


def get_real_client_ip(request: Request) -> str:
    """Return the real caller IP for rate-limit bucketing.

    See module docstring for the resolution priority. In short: the
    authenticated edge header first (MEH-2298, opt-in); then, behind a
    trusted proxy, `X-Real-IP`, then the second-to-last X-Forwarded-For
    entry; `request.client.host` otherwise.
    """
    return resolve_client_ip(request)[0]


def _is_site_server(request: Request) -> bool:
    """A page render or an existence check by our own site, not a visitor."""
    # DO NOT drop the client-IP check: the middleware stamps the secret on a
    # visitor's /api call too, always with her IP. That call is hers.
    return (
        request.headers.get(EDGE_CALLER_HEADER) == SITE_SERVER_CALLER
        and EDGE_CLIENT_IP_HEADER not in request.headers
        and _has_edge_secret(request)
    )


def public_read_key(request: Request) -> str:
    """Bucket for a public read that the site's own server also makes.

    A visitor is keyed by IP as everywhere else. The site's server takes
    one of SITE_SERVER_SHARDS buckets, so one busy minute on the site does not
    refuse the pages of everyone. Not for a route that takes a token or a
    code: nothing there needs more than one visitor's budget.
    """
    if _is_site_server(request):
        # DO NOT take turns with one counter: a page that makes ten reads would
        # send each path to the same bucket every time.
        shard = random.randrange(SITE_SERVER_SHARDS)  # noqa: S311 - not a secret
        return f"{SITE_SERVER_CALLER}:{shard}"
    return get_real_client_ip(request)


def _no_email_fallback(request: Request, reason: str) -> str:
    """SEN-004 (MEH-775): return a key-less bucket, never "".

    A falsy key makes slowapi skip the limit, so a missing/undecodable email
    would otherwise disable per-email rate limiting on the auth route. One
    bucket per visitor (MEH-4900): a signed-in upgrade sends no email either,
    and one shared bucket let any visitor use up everybody's. Logged so the fallback is observable without
    re-creating the slowapi "Empty value" error noise.
    """
    path = getattr(getattr(request, "url", None), "path", "<unknown>")
    logger.info(
        "rate_limit.email_key_fallback",
        reason=reason,
        route=path,
    )
    return f"{NO_EMAIL_BUCKET}:{get_real_client_ip(request)}"


def _canonical_email(raw: str) -> str:
    """MEH-3373: the bucket key is the address the HANDLER will see.

    Every route keyed on this declares the field as pydantic `EmailStr`, and
    EmailStr accepts more than one spelling of one address: a display name
    ("A <v@x.com>"), fullwidth letters or an ideographic full stop in the
    domain, NFC/NFD forms. Keyed on the raw string, each spelling opened a
    fresh bucket and the per-email limit was no limit. So the key goes through
    the same parser. A string the parser rejects never reaches the handler
    (422); it is keyed on its stripped lower-case form.
    """
    # DO NOT key on the raw body string — see above.
    stripped = raw.strip()
    try:
        parsed = validate_email(stripped)[1].lower()
    except Exception:  # noqa: BLE001 — any parser failure: fall back, never raise in a key_func
        return stripped.lower()
    return _one_mailbox(parsed)


_GMAIL_DOMAINS = frozenset({"gmail.com", "googlemail.com"})


def _one_mailbox(address: str) -> str:
    """Spellings that are different addresses to the parser and one inbox to
    the person: a `+tag`, and dots in a Gmail local part. Merged in the KEY
    only — the stored and mailed address is untouched — so `v+1@`, `v+2@` …
    cannot each open a bucket and all land in one inbox. Merging can only make
    a bucket fuller, never emptier."""
    local, _, domain = address.rpartition("@")
    local = local.split("+", 1)[0]
    if domain in _GMAIL_DOMAINS:
        local = local.replace(".", "")
        domain = "gmail.com"
    return f"{local}@{domain}" if local else address


def email_from_body(request: Request) -> str:
    """MEH-306: per-email rate-limit key for /auth/forgot-password,
    /auth/register, /auth/register/producer, and (MEH-3373) the account-less
    sign-up routes in routers/registrations.py.

    FastAPI parses the JSON body to validate against the Pydantic model
    BEFORE slowapi's @limiter.limit wrapper invokes key_func, so by the
    time we're called, request._body is already cached. Reading it is
    non-blocking; await is unnecessary (slowapi key_func is sync).

    Returns the lower-cased email so case-only differences cannot bypass
    the per-email bucket. On any missing/empty/undecodable email, falls back
    to NO_EMAIL_BUCKET (SEN-004) — a non-empty shared bucket — so slowapi
    still enforces the limit instead of skipping it.
    """
    body = getattr(request, "_body", None)
    if not body:
        return _no_email_fallback(request, "no_body")
    try:
        decoded = json.loads(body)
        if not isinstance(decoded, dict):
            return _no_email_fallback(request, "non_dict_body")
        email = decoded.get("email", "")
        if isinstance(email, str) and email.strip():
            return _canonical_email(email)
        return _no_email_fallback(request, "missing_email")
    except (json.JSONDecodeError, AttributeError, UnicodeDecodeError):
        return _no_email_fallback(request, "decode_error")


def _resolve_storage_uri() -> str:
    """Where slowapi keeps its counters.

    Default `safememory://` — the in-process store (rate_limit_storage.py).
    In one process that is correct, but counters then live per process: with
    several web containers each enforces the limit on its own, so the true
    ceiling is multiplied by the fleet size. Set `RATELIMIT_STORAGE_URI` to a
    shared backend (e.g. `redis://…`) so every container counts into one
    window. Enabling a redis:// URI needs the `redis` package installed and a
    Redis service provisioned (its own docs/ACCESS.md row). Unset or blank →
    the safe in-memory default, so nothing changes until it is deliberately
    turned on.
    """
    return os.getenv("RATELIMIT_STORAGE_URI", "").strip() or "safememory://"


limiter = Limiter(key_func=get_real_client_ip, storage_uri=_resolve_storage_uri())


def refused_wait(request: Request, window: int) -> int:
    """Seconds until the limit that refused this request opens again. The whole
    window when that can't be read: a wait too long beats one too short."""
    current = getattr(request.state, "view_rate_limit", None)
    if not current:
        return window
    item, keys = current
    try:
        counters = request.app.state.limiter.limiter
        reset_at, _ = counters.get_window_stats(item, *keys)
    except Exception:  # noqa: BLE001 — a sentence is never worth a 500
        return window
    left: int = math.ceil(reset_at - time.time())
    return max(1, left)


def apply_rate_limit_headers(request: Request, response: Response) -> Response:
    """MEH-2109 (Ora scan 10/12): say the route's limit on its response.

    slowapi's own `headers_enabled` raises on every limited handler that
    returns a model instead of a `Response`, so the headers are written here,
    from the limit slowapi recorded on `request.state` while it counted the
    request. Every limited response states its policy (`X-RateLimit-Limit`,
    and `RateLimit-Policy` of the IETF httpapi draft). Only a response no
    shared cache keeps also states what is left of the caller's window, since
    an edge cache would hand one caller's count to everyone after them. With
    several limits on one route, slowapi records the one it refused on, or
    else the finest-grained one, so that is the one described.
    """
    current = getattr(request.state, "view_rate_limit", None)
    if not limiter.enabled or not current:
        return response
    item, keys = current
    window = int(item.get_expiry())
    response.headers["X-RateLimit-Limit"] = str(item.amount)
    response.headers["RateLimit-Policy"] = f'"default";q={item.amount};w={window}'
    if "public" in response.headers.get("Cache-Control", ""):
        return response
    if response.status_code == 429 and not getattr(
        request.state, "refused_by_limiter", False
    ):
        # A 429 the handler raised itself (e.g. the MEH-3372 login lockout)
        # has its own window; the route's budget would say the wrong thing.
        return response
    try:
        reset_at, remaining = limiter.limiter.get_window_stats(item, *keys)
    except Exception:  # noqa: BLE001 — a header is never worth a 500
        return response
    reset_in = max(0, int(reset_at - time.time()))
    response.headers["X-RateLimit-Remaining"] = str(remaining)
    response.headers["X-RateLimit-Reset"] = str(int(reset_at))
    response.headers["RateLimit"] = f'"default";r={remaining};t={reset_in}'
    if response.status_code == 429:
        # slowapi writes Retry-After only with its own headers switched on.
        response.headers["Retry-After"] = str(max(1, reset_in))
    return response


# MEH-3372: failed logins per address. Kept on the limiter's own storage and
# strategy, so it shares the in-process counters (and their reset) with every
# decorator limit. The key goes through _canonical_email — the same address
# the per-email decorators key on — so another spelling is not a fresh budget.
LOGIN_FAILURE_LIMIT = parse_limit("10/15 minutes")
_LOGIN_FAILURE_SCOPE = "login-failures"


TOO_MANY_TODAY = "יותר מדי ניסיונות היום. אפשר לנסות שוב מחר."


def within_budget(limit: str, scope: str, *key: object) -> bool:
    """Spend one from a budget that is counted by hand (by account, by group),
    on the limiter's own storage. False when it was already used up."""
    return bool(limiter.limiter.hit(parse_limit(limit), scope, *map(str, key)))


def budget_left(limit: str, scope: str, *key: object) -> bool:
    """What `within_budget` would answer, with nothing spent."""
    return bool(limiter.limiter.test(parse_limit(limit), scope, *map(str, key)))


def within_mailbox_budget(limit: str, scope: str, email: str) -> bool:
    """`within_budget` for one inbox, whichever way its address is spelled."""
    return within_budget(limit, scope, _canonical_email(email))


def login_failures_exceeded(email: str) -> bool:
    """True when this address has used its failed-login budget."""
    return not limiter.limiter.test(
        LOGIN_FAILURE_LIMIT, _LOGIN_FAILURE_SCOPE, _canonical_email(email)
    )


def record_login_failure(email: str) -> None:
    """Count one failed login for this address. A successful login is never
    counted: the budget is for guesses."""
    limiter.limiter.hit(
        LOGIN_FAILURE_LIMIT, _LOGIN_FAILURE_SCOPE, _canonical_email(email)
    )
