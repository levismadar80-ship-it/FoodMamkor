from collections.abc import Awaitable, Callable
import time as _time

import structlog
from asgi_correlation_id import CorrelationIdMiddleware, correlation_id
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import PlainTextResponse, Response
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import DataError
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Receive, Scope, Send

from app import problem_details
from app.api_errors import api_error_detail
from app.db_errors import data_error, nul_in_value
from app.config import settings
from app.body_limit import BodySizeLimitMiddleware
from app.db_bulkhead import DbBulkheadMiddleware
from app.etag import ETagMiddleware
from app.rate_limit import apply_rate_limit_headers, limiter, resolve_client_ip
from app.logging_config import log_refusal
from app.services.analytics import record_request
from app.utils.pii import redact_url_tokens  # MEH-2974

# MEH-483: Sentry SDK is not yet wired in backend (frontend-only today,
# tracked in MEH-376/379). Shim no-ops cleanly until the follow-up
# ticket adds `sentry_sdk.init(...)`.
try:  # pragma: no cover — exercised once sentry_sdk lands
    import sentry_sdk as _sentry_sdk
except ImportError:  # pragma: no cover
    _sentry_sdk = None  # type: ignore[assignment]

log = structlog.get_logger("mehamakor.middleware")


def _redact_email(addr: str | None) -> str:
    """MEH-493: PII-safe email redaction for Sentry user context.

    `'alice@gmail.com'` → `'a***@gmail.com'`. Empty / None / no-`@`
    inputs return `'<no-email>'` so Sentry never sees a half-redacted
    address.
    """
    if not addr or "@" not in addr:
        return "<no-email>"
    local, _, domain = addr.partition("@")
    if not local:
        return "<no-email>"
    return f"{local[0]}***@{domain}"


# DO NOT treat a card asking to "add security headers" or "ship CSP in
# Report-Only" as green-field work without reading this function (and its
# frontend twin, next.config.js's securityHeaders) first. This baseline has
# lived here since 2026-04-08 (37b39940e), and the frontend's CSP already
# ENFORCES. MEH-1959 re-litigated that exact false premise 3x (2026-08-11,
# -14, -15) — see the MEH-1959 Linear comments for full file:line evidence.
# Weakening HSTS in this function (dropping preload / shortening max-age)
# would be a security regression, not a baseline addition — don't do it
# without an explicit, informed decision from Sapir.
def apply_security_headers(request: Request, response: Response) -> Response:
    """Set the baseline headers on `response`. Shared by the HTTP middleware
    below and by `server_error_with_headers` (MEH-2761), so the two cannot
    drift."""
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=(self)"
    )
    # MEH-783: HSTS for parity with the frontend origin (next.config.js
    # securityHeaders). Browsers honor it only over HTTPS, which is how the
    # API is served in production (Railway); harmless over plain HTTP in dev.
    # CSP intentionally NOT set here — it stays a frontend-only concern.
    response.headers["Strict-Transport-Security"] = (
        "max-age=63072000; includeSubDomains; preload"
    )
    # MEH-2298: which path keyed this request's rate limit (edge / real-ip /
    # xff / peer). A label only — never the IP itself — so the Vercel→Railway
    # path can be verified from a browser's devtools without Railway logs.
    response.headers["X-Client-IP-Source"] = resolve_client_ip(request)[1]
    return response


def limiter_refusal(request: Request, exc: RateLimitExceeded) -> Response:
    """slowapi's own 429, marked so `apply_rate_limit_headers` knows the
    limiter refused it. A 429 a handler raises itself (the MEH-3372 login
    lockout, the email-change guard) keeps its own Retry-After and is never
    described with the route's window."""
    request.state.refused_by_limiter = True
    # MEH-2109: a problem document when the client asks for one.
    return problem_details.rate_limited(request, exc)


def keep_personal_answers_out_of_caches(request: Request, response: Response) -> None:
    """MEH-4860: an answer to a signed-in request, and one that opens a session
    (a cookie on it), is not kept by the browser or a cache on the way.

    Fills a missing rule only. The public catalog sets its own value, also for
    a signed-in reader, and overwriting it would switch off the edge cache; an
    anonymous answer stays without a rule, for the ETag layer (app/etag.py)."""
    if "cache-control" in response.headers:
        return
    if "authorization" in request.headers or "set-cookie" in response.headers:
        response.headers["Cache-Control"] = "private, no-store"


async def add_security_headers(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    response: Response = await call_next(request)
    # MEH-2109: the API has one version so far; saying so lets an agent pin it
    # and notice a change (the public spec documents the header and policy).
    response.headers["API-Version"] = "1"
    apply_rate_limit_headers(request, response)
    keep_personal_answers_out_of_caches(request, response)
    return apply_security_headers(request, response)


async def server_error_with_headers(request: Request, exc: Exception) -> Response:
    """MEH-2761: the 500 for an unhandled exception, with the security headers.

    Starlette builds that 500 in ServerErrorMiddleware, which always sits
    OUTSIDE every user middleware, so `add_security_headers` never saw it and
    the response left with none of the headers (measured 06/11). Registering
    a handler for `Exception` is how Starlette lets the app shape that
    response; the middleware still re-raises `exc` after sending it, so server
    logs and Sentry see the exception exactly as before. Body unchanged.

    MEH-1943 (17/12): it also carries `X-Request-ID`, which
    CorrelationIdMiddleware cannot add to this response either (it sits
    inside ServerErrorMiddleware; asgi-correlation-id README, «Exception
    handling»). Its contextvar is already reset here, so the id comes from
    `request.state.request_id`, which SentryRequestScopeMiddleware sets. The
    site shows its first characters as the incident reference, and Sentry
    has the same id as the `request_id` tag.
    """
    response = PlainTextResponse("Internal Server Error", status_code=500)
    rid = getattr(request.state, "request_id", None)
    if rid:
        response.headers["X-Request-ID"] = rid
    return apply_security_headers(request, response)


async def record_request_metrics(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    start = _time.monotonic()
    try:
        response: Response = await call_next(request)
        try:
            log_refusal(request, response, _try_extract_user_id)
        except Exception:
            log.warning("[security] refusal line failed (non-fatal)", exc_info=True)
        return response
    finally:
        duration_ms = (_time.monotonic() - start) * 1000.0
        try:
            record_request(duration_ms)
        except Exception:
            log.debug("[metrics] record_request failed (non-fatal)", exc_info=True)


class SentryRequestScopeMiddleware:
    """MEH-483 + MEH-493: bind request_id + route + method tags, plus
    request_info structured context, plus best-effort user.id, to the
    current Sentry scope on every request.

    Pure ASGI middleware (MEH-1906 — converted off ``BaseHTTPMiddleware``:
    that base class is what Starlette's own docs flag as problem-prone,
    and it's implicated in a boot-dependent RecursionError on
    ``/producers/by-slug/*`` on staging — see MEH-1906. The
    ``BaseHTTPMiddleware`` machinery is eliminated by this conversion (the
    anyio task group, the ``call_next`` hop, the streaming re-emit); the
    RecursionError's root cause was NOT proven, so this is not claimed as
    a fix. Patterned after
    Starlette's own shipped middlewares, e.g.
    ``starlette/middleware/cors.py:78-96`` (chain-of-ASGI-apps,
    non-``http`` scopes delegated untouched).

    Plan B middleware ordering (locked, unchanged by this conversion):
    registered AFTER ``CorrelationIdMiddleware`` in ``add_middleware``
    order. Starlette wraps middleware in reverse, so the later
    ``add_middleware`` call becomes INNER on request-in. Request flow:

        CORS  →  CorrelationId (sets contextvar)
              →  SentryRequestScope (reads contextvar, tags Sentry scope)
              →  SlowAPI  →  handler

    By tagging on request-in (before delegating to ``self.app``), any
    handler exception that bubbles into Sentry already carries the
    bindings. No-ops cleanly when ``sentry_sdk`` isn't installed (current
    state — SDK init tracked in MEH-500). The MEH-493 additions
    (``set_context("request_info", ...)`` + ``set_user({"id": sub})``)
    follow the same fail-open posture: any extraction failure is
    swallowed, the request continues unaffected.

    PII guard (MEH-493):
      - NEVER attached: passwords, JWT tokens, OAuth secrets, request
        body, session keys, full email.
      - Allowed: route, method, full URL, client IP, request_id,
        user.id (opaque UUID from JWT ``sub`` claim).
      - Email: redacted via ``_redact_email`` before attach. Currently
        unused because the access-token claims set
        (``backend/app/auth.py:38-57``) does not include email — the
        helper ships ready for MEH-500's ``before_send`` hook to
        enrich from the User row if desired.

    **What this conversion does NOT remove — measured, not assumed
    (MEH-1906 follow-up).** Sentry's span wrapper still applies to this
    class. ``patch_middlewares`` (sentry_sdk/integrations/starlette.py:411)
    patches ``Middleware.__init__`` so that EVERY class passed to
    ``add_middleware`` gets ``_enable_span_for_middleware``, regardless of
    base class. Measured against the merged conversion with the FastAPI
    integration initialised, ``SentryRequestScopeMiddleware.__call__``
    ``.__name__`` is still ``_create_span_call``. So Sentry remains in the
    frame; what changed is the frame's SHAPE, which is precisely the value
    here — the next occurrence yields a differently-shaped trace instead of
    one identical to itself.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # MEH-1943: keep the id on the request itself. CorrelationIdMiddleware
        # resets its contextvar on the way out, before ServerErrorMiddleware
        # calls `server_error_with_headers`, so the 500 reads it from here.
        scope.setdefault("state", {})["request_id"] = correlation_id.get()

        if _sentry_sdk is not None:
            request = Request(scope, receive=receive)
            rid = correlation_id.get()
            try:
                # MEH-4717: configure_scope() is deprecated in sentry-sdk 2.x.
                # It handed back this same isolation scope (and created a trace
                # propagation context if the scope had none, which the SDK does
                # by itself when one is needed; sentry_sdk/api.py).
                sentry_scope = _sentry_sdk.get_isolation_scope()
                if rid:
                    sentry_scope.set_tag("request_id", rid)
                # MEH-2974: REDACTED, both of them. Three routes carry a
                # bearer token in the path — /claim/<jwt>,
                # /owner-invite/<token>, /registration(s)/<token> — and
                # Sentry is a third-party processor. `before_send`
                # (sentry.py) drops and burst-limits but performs no URL
                # redaction, so until now any captured exception or sampled
                # trace on one of those routes shipped a live credential.
                # `producer_claim.py:76-81` is the written decision this
                # restores server-side; the client half has been in
                # frontend/lib/claim-token.js since MEH-2324.
                # Railway's own access log is NOT covered — it is not ours
                # to scrub, and it stays a recorded residual risk.
                sentry_scope.set_tag("route", redact_url_tokens(request.url.path))
                sentry_scope.set_tag("method", request.method)
                # MEH-493 — request_info structured context.
                sentry_scope.set_context(
                    "request_info",
                    {
                        "url": redact_url_tokens(str(request.url)),
                        "method": request.method,
                        "client": request.client.host
                        if request.client is not None
                        else "unknown",
                    },
                )
                # MEH-493 — best-effort user.id from JWT sub claim.
                # No DB lookup (perf + middleware-decoupling).
                # Lazy import keeps the auth module out of the
                # cold-import path for unauthenticated routes.
                user_id = _try_extract_user_id(request)
                if user_id is not None:
                    sentry_scope.set_user({"id": user_id})
            except Exception:  # pragma: no cover — defensive only
                log.debug("[sentry] scope tag bind failed", exc_info=True)

        await self.app(scope, receive, send)


def _try_extract_user_id(request: Request) -> str | None:
    """MEH-493: best-effort JWT ``sub`` extraction for Sentry user context.

    Returns the ``sub`` claim (user UUID as string) or ``None`` on any
    failure — missing header, malformed token, expired, wrong scope,
    decode error. Never raises. No DB lookup by design.
    """
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.lower().startswith("bearer "):
        return None
    token = auth_header[7:].strip()
    if not token:
        return None
    try:
        from joserfc import jwt as _jose_jwt  # lazy import

        from app.auth import _jwt_key
        from app.config import settings as _settings

        token_obj = _jose_jwt.decode(
            token, _jwt_key(), algorithms=[_settings.algorithm]
        )
        sub = token_obj.claims.get("sub")
        return str(sub) if sub else None
    except Exception:  # JoseError, ImportError, anything — fail-open
        return None


def install_middlewares(app: FastAPI) -> None:
    """Register middleware in the order required by the existing chain.

    Locked ordering (Plan B per MEH-483 review):

    ``add_middleware`` calls (Starlette wraps in reverse — later call =
    inner on request-in)::

        ETagMiddleware               # innermost — MEH-2109, hands GZip one chunk
        GZipMiddleware               # MEH-1833, see note below
        DbBulkheadMiddleware         # MEH-2955
        BodySizeLimitMiddleware      # MEH-3374 — outside the bulkhead
        SlowAPIMiddleware
        SentryRequestScopeMiddleware # NEW — must run AFTER CorrelationId
        CorrelationIdMiddleware      # sets `request_id` contextvar
        CORSMiddleware               # outermost add_middleware

    Decorator middlewares (registered after, become outer of all
    ``add_middleware`` layers)::

        add_security_headers
        record_request_metrics

    Request-in flow::

        record_metrics → security_headers → CORS → CorrelationId
                       → SentryRequestScope → SlowAPI → BodySizeLimit
                       → DbBulkhead → GZip → ETag → handler

    Why this order:
    - CorrelationId must wrap SlowAPI so 429 responses carry
      ``X-Request-ID`` (pre-existing invariant — MEH-XXX).
    - SentryRequestScope must be INNER to CorrelationId so the
      ``request_id`` contextvar is populated when its ``__call__``
      runs. Reading the contextvar from a decorator-style
      (outermost) middleware before ``call_next`` returns empty —
      that mistake was caught in code review and locked here.
    """
    app.state.limiter = limiter
    # MEH-2109: each 4xx handler is FastAPI's / slowapi's own, answered as an
    # RFC 9457 problem document only when the client sends
    # `Accept: application/problem+json` (app/problem_details.py). The 429 goes
    # through limiter_refusal first, so the rate-limit headers still know the
    # limiter refused it.
    app.add_exception_handler(
        RateLimitExceeded,
        limiter_refusal,  # type: ignore[arg-type]  # slowapi types the handler for its own exception
    )
    app.add_exception_handler(StarletteHTTPException, problem_details.http_error)
    app.add_exception_handler(RequestValidationError, problem_details.validation_error)
    # MEH-4443: a value longer than its varchar(n) column answers 422, not 500.
    app.add_exception_handler(DataError, data_error)
    # MEH-4467: a NUL character in a value answers 422, not 500.
    app.add_exception_handler(ValueError, nul_in_value)
    # MEH-2761: Starlette hands an `Exception` handler to ServerErrorMiddleware
    # (outermost), so this is the only way the 500 gets the security headers.
    app.add_exception_handler(Exception, server_error_with_headers)

    # MEH-1833: GZip added FIRST, i.e. INNERMOST — it wraps the router directly.
    # The position is load-bearing and was corrected after a failing control
    # test. Starlette's GZipResponder skips compression only when it sees the
    # WHOLE body in one `http.response.body` message —
    # `len(body) < minimum_size and not more_body`. It never consults
    # Content-Length. At the time this comment was written,
    # `SentryRequestScopeMiddleware` was a BaseHTTPMiddleware, which re-emits
    # the response as a STREAM (`more_body=True`), so with GZip anywhere
    # outside it that condition was never true and every response was
    # compressed regardless of size — measured: a few-byte `/producers/count`
    # payload came back `content-encoding: gzip`. Innermost, GZip receives the
    # handler's single complete chunk and the 1 KB floor actually applies.
    # MEH-1906 converted SentryRequestScopeMiddleware to pure ASGI (plain
    # pass-through, no re-emission), which removes THAT middleware as the
    # example — but NOT the hazard, and the position below is still
    # load-bearing rather than merely harmless. `app.middleware("http")` at
    # the bottom of this function wraps `add_security_headers` and
    # `record_request_metrics` in BaseHTTPMiddleware, and both sit OUTERMOST,
    # so a streaming re-emitter still exists outside GZip. Measured on the
    # merged conversion: 2 such instances. DO NOT move GZip outward on the
    # basis that the Sentry middleware no longer streams.
    # Pinned by tests/test_public_cache_and_gzip.py
    # ::test_a_streaming_re_emitter_still_sits_outside_gzip.
    # Still outside the route handler, so the Cache-Control the two catalog
    # GETs set is written before GZip rewrites body + Content-Length.
    # Trade-off accepted: SlowAPI's 429 short-circuits outside this layer and
    # is therefore never compressed — those bodies are a few dozen bytes.
    # MEH-2109: ETag + 304 for anonymous GETs (app/etag.py). Added BEFORE
    # GZip, so it is the one layer INSIDE it: it hashes the body before
    # compression (gzip output carries a timestamp, so a tag taken outside
    # would change on every request), and it hands GZip the whole body in
    # ONE message, so GZip's 1 KB floor above still applies. Pinned by
    # tests/test_public_cache_and_gzip.py and tests/test_meh2109_etag.py.
    app.add_middleware(ETagMiddleware)
    app.add_middleware(GZipMiddleware, minimum_size=1024)

    # MEH-2955: cap requests in flight at min(DB pool, threadpool tokens) so a
    # burst cannot deadlock the process (db_bulkhead.py docstring). Directly
    # outside GZip (which must stay innermost) and INSIDE CORS, CorrelationId
    # and the security headers, so a 503 still carries all of them — as do the
    # 408 / 413 it sends since MEH-3297, when it reads the request body before
    # the slot. Pinned by tests/test_meh2955_db_bulkhead.py and
    # tests/test_meh3297_bulkhead_slow_body.py.
    app.add_middleware(DbBulkheadMiddleware)

    # MEH-3374: 413 above 6 MB, by Content-Length and by counting what arrives.
    # Directly OUTSIDE the bulkhead, so a refused body never holds a DB slot
    # (and a body the bulkhead reads itself is counted too), and INSIDE CORS,
    # CorrelationId and the security headers, so the 413 carries all of them.
    # Pinned by tests/test_meh3374_body_size_limit.py.
    app.add_middleware(BodySizeLimitMiddleware)

    app.add_middleware(SlowAPIMiddleware)
    # SentryRequestScope must be added AFTER SlowAPI but BEFORE
    # CorrelationId so it ends up INNER to CorrelationId on request-in.
    app.add_middleware(SentryRequestScopeMiddleware)
    app.add_middleware(CorrelationIdMiddleware, header_name="X-Request-ID")

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Requested-With",
            "X-Request-ID",
        ],
        expose_headers=["X-Request-ID"],
    )

    app.middleware("http")(add_security_headers)
    app.middleware("http")(record_request_metrics)


# ---------------------------------------------------------------------------
# Requests another site starts (MEH-4467, OWASP ASVS 5.0 V3.5.1 and V3.5.3).
# Route dependencies, for the few routes that change something without a
# bearer token: logout and verify-email in routers/auth.py. Every other
# write to someone's data needs a bearer token or a JSON body, which another
# site cannot send without a CORS preflight. They never replace a route's own checks.
# ---------------------------------------------------------------------------
def refuse_other_sites(request: Request) -> None:
    """403 when the browser says another site started the request. A caller
    that sends no Sec-Fetch-Site (an old browser, a script) passes: the header
    is set by the browser and no page can change it."""
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(
            status_code=403, detail=api_error_detail("forbidden", "אין הרשאה")
        )


def refuse_page_opens(request: Request) -> None:
    """As above, and also 403 when the address itself was opened (a link, the
    address bar): only the site's own code may call it."""
    refuse_other_sites(request)
    if request.headers.get("sec-fetch-mode") == "navigate":
        raise HTTPException(
            status_code=403, detail=api_error_detail("forbidden", "אין הרשאה")
        )
