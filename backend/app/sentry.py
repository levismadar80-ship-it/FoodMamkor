"""MEH-500: backend Sentry SDK init.

Activates the MEH-483 + MEH-493 ``SentryRequestScopeMiddleware`` shim
by making ``sentry_sdk`` importable AND initialized. The shim's
``try: import sentry_sdk`` block (``backend/app/middleware.py:21-24``)
flips from ``None`` → live SDK once this module's ``init_sentry()``
runs at boot.

Called once from ``main.py`` BEFORE ``FastAPI()`` instantiation so any
exception during app construction is captured. Reads env via
``os.getenv`` directly (NOT ``app.config.settings``) to stay decoupled
from pydantic-settings init order.

Verify-on-staging contract: dashboard receipt is verified manually
(see PR #552 body / MEH-500 DoD). Local CC sandbox cannot reach
Sentry's ingest host (MEH-2090).
"""

import contextlib
import hashlib
import logging
import os
import threading
import time
from collections.abc import Iterator
from typing import TYPE_CHECKING, Any

from app.utils.pii import redact_url_tokens

if TYPE_CHECKING:
    from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# MEH-2114: SDK-side event budget.
#
# The Sentry Developer (free) plan has NO Spike Protection, NO pay-as-you-go
# and NO server-side rate limits — the SDK is the only budget control that
# exists, and it had none configured (init was traces_sample_rate only).
#
# Measured (Sentry API, org df7d71a2ad7a, 30d window, read 2026-08-16):
#   RecursionError /producers/by-slug/{slug}  4519+235+67+52+22 = 4,895  (5 groups)
#   ValidationError /auth/register (exception)                     670
#   [EMAIL] NOT SENT ... (the LOG TWIN of the line above)          670
#   IntegrityError seed_data in seed                               204
#                                                              -------
#                                                                6,439
# Against a 5,000 errors/month quota, with a ~250/day steady-state baseline
# (= 7,500/month) measured 05–16/08 while 100% was dropped Over-Quota.
#
# The budget is enforced by a per-fingerprint burst cap (see _burst_allow).
# Arithmetic, per fingerprint:
#     BURST_LIMIT / BURST_WINDOW_SECONDS
#   = 3 per 6h = 12/day = 360/month
# so the quota funds 13 permanently-saturating fingerprints (13*360 = 4,680)
# before anything is lost to Over-Quota. Six fingerprints are active today
# (5 RecursionError + 1 register email) => 2,160/month, 43% of quota.
#
# DO NOT swap this for Redis or a metrics pipeline (MEH-2114 over-engineering
# guard) — an in-memory dict with TTL eviction is the whole design.
# ---------------------------------------------------------------------------

#: Events per fingerprint allowed through per window. The FIRST event of any
#: fingerprint is always one of them — see _burst_allow's new-bucket branch.
BURST_LIMIT = 3

#: Rolling window, seconds. 6h => 4 windows/day => 12 events/day/fingerprint.
BURST_WINDOW_SECONDS = 6 * 60 * 60

#: Sample rate applied by error_sampler() to a fingerprint that has already
#: blown the burst cap. New and rare fingerprints always sample at 1.0.
NOISY_SAMPLE_RATE = 0.05

#: Hard bound on the counter dict (trap 3 — an unbounded counter is a leak).
#: 512 fingerprints * (40-char key + small tuple) stays well under 100 KB.
MAX_TRACKED_FINGERPRINTS = 512

#: logger name -> required message prefix, for stdlib-`logging` records that
#: duplicate an explicit capture_exception made at the same swallow point.
#:
#: Keyed on BOTH the logger and the message prefix, deliberately. Matching on
#: the logger name alone would suppress every future non-exception ERROR added
#: to that module — including one with no paired capture_exception, which would
#: then be lost from Sentry entirely with nothing to indicate it. Binding the
#: rule to the message it was written for keeps the blast radius equal to the
#: documented case. Behaviour today is unchanged: both `logger.error` calls in
#: email.py (`:104` and `:146`) carry this prefix.
_DUPLICATE_LOG_PREFIXES = {"app.services.email": "[EMAIL] NOT SENT"}

#: MEH-2116 — thread-local re-entrancy latch for the two SDK hooks.
#:
#: The loop this closes was MEASURED, not theorised: forcing the fail-open
#: branch below gives a ``logging.Logger.handle`` nesting depth of 40 at
#: ``recursionlimit=600`` and 134 at 2000 — LINEAR in the limit, i.e. bounded
#: only by stack exhaustion. The driver is not this module; it is sentry-sdk's
#: patched ``callHandlers``:
#:
#:     logger.exception (here)
#:       -> sentry_patched_callhandlers   integrations/logging.py:191
#:       -> _handle_record                integrations/logging.py:143
#:       -> emit -> capture_event -> _prepare_event
#:       -> before_send                   client.py:878
#:       -> logger.exception (here)       <- closes the cycle
#:
#: ``callHandlers`` is patched in a ``finally``, so it runs whatever the record's
#: level is. Lowering the level (layer 3) narrows the blast radius but cannot
#: break the cycle on its own, and neither can the burst cap — the nested event
#: is a DIFFERENT fingerprint each time it carries a new traceback.
#:
#: Layer 1 (``ignore_logger`` in ``init_sentry``) stops the capture at the
#: source. This latch is layer 2: it holds even when layer 1 is absent — an SDK
#: too old to expose ``ignore_logger``, or an ``init_sentry`` that raised before
#: reaching it. Both layers are cheap; neither is sufficient alone.
_hook_reentry = threading.local()


@contextlib.contextmanager
def _hook_guard() -> Iterator[bool]:
    """Yield True on first entry, False if this thread is already inside a hook.

    Thread-local by construction: a re-entrant call can only arrive on the SAME
    thread, because it is driven by a logging call made inside the hook itself.
    A lock would be wrong here — it would deadlock on exactly that path.
    """
    if getattr(_hook_reentry, "active", False):
        yield False
        return
    _hook_reentry.active = True
    try:
        yield True
    finally:
        _hook_reentry.active = False


def _reset_hook_reentry() -> None:
    """Test seam — clear the latch. Not called in production."""
    _hook_reentry.active = False


_burst_lock = threading.Lock()
# fingerprint -> [window_start, count, noisy_until]
_burst_state: dict[str, list[float]] = {}


def _reset_budget_state() -> None:
    """Test seam — clear the burst counter. Not called in production."""
    with _burst_lock:
        _burst_state.clear()


def _exception_values(event: dict[str, Any]) -> list[Any]:
    """The event's exception chain, or [] for a log/message event."""
    return ((event.get("exception") or {}).get("values")) or []


def _is_duplicate_log_twin(event: dict[str, Any]) -> bool:
    prefix = _DUPLICATE_LOG_PREFIXES.get(event.get("logger") or "")
    if prefix is None:
        return False
    logentry = event.get("logentry") or {}
    message = str(logentry.get("message") or event.get("message") or "")
    return message.startswith(prefix)


def _is_seed_data_frame(frame: dict[str, Any]) -> bool:
    module = str(frame.get("module") or "")
    filename = str(frame.get("filename") or "")
    return (
        module == "seed_data"
        or module.startswith("seed_data.")
        or filename.endswith("seed_data.py")
    )


def _is_seed_integrity_error(value: dict[str, Any]) -> bool:
    if not str(value.get("type") or "").endswith("IntegrityError"):
        return False
    frames = ((value.get("stacktrace") or {}).get("frames")) or []
    return any(_is_seed_data_frame(frame) for frame in frames)


def _drop_reason(event: dict[str, Any]) -> str | None:
    """Unconditional drops. Returns a reason string, or None to keep.

    Three classes, the first two measured in the header block above, the
    third in ``_is_mcp_protocol_answer``. None is a
    volume heuristic — each drops a report that is *redundant with, or not
    about,* a user flow, so no signal is lost:

    1. ``duplicate-log-twin`` — the /auth/register email failure is reported
       TWICE for one underlying failure. ``email.py:90`` calls
       ``capture_background_exception`` (=> the event WITH the stack trace,
       Sentry group MEHAMAKOR-BACKEND-N) and ``email.py:91-98`` then calls
       ``logger.error``, which sentry-sdk's default LoggingIntegration
       captures as a SECOND, stack-trace-less event (group
       MEHAMAKOR-BACKEND-M). Both read 670 events. We keep the exception and
       drop the log twin.

       Note this does NOT contradict sentry.py's own docstring at :84-89:
       that paragraph explains LoggingIntegration cannot see *structlog*
       calls, which bypass stdlib logging. ``app.services.email`` uses
       stdlib ``logging.getLogger`` (email.py:33), so it IS captured — which
       is precisely why the twin exists.

       The ERROR log line itself is untouched and still reaches Railway
       stdout; only its Sentry copy goes away.

       This also closes a PRE-EXISTING leak in the same module. email.py's
       ``_missing_key_reported`` latch (``email.py:44``) exists so a missing
       RESEND_API_KEY reports to Sentry ONCE per process instead of once per
       email — but the throttled branch still calls ``logger.error``
       (``email.py:146``), which LoggingIntegration captured, so the latch was
       emitting a Sentry event per send anyway. That branch's message carries
       the same prefix, so it is covered here and the latch now does what its
       own comment says it does.

    2. ``seed-data-integrity`` — the seed script's FK violation
       (``seed_data in seed``, 204 events) arrives via
       ``startup.py:171``'s ``capture_background_exception(task="db_init")``.
       Deliberately matched on IntegrityError **plus a seed_data frame**
       rather than on the ``db_init`` task tag: a failing Alembic migration
       reports under the same tag and is real signal that must survive.

    3. ``mcp-protocol-answer`` — an ``MCPError`` that the SDK's MCP
       integration reports for an answer the server gave a client on purpose
       (unknown tool, resource, prompt). A real crash under it was already
       sent by ``logger.exception``; see ``_is_mcp_protocol_answer``.
    """
    values = _exception_values(event)
    if not values and _is_duplicate_log_twin(event):
        return "duplicate-log-twin"
    if any(_is_seed_integrity_error(value) for value in values):
        return "seed-data-integrity"
    if any(_is_mcp_protocol_answer(value) for value in values):
        return "mcp-protocol-answer"
    return None


def _is_mcp_protocol_answer(value: dict[str, Any]) -> bool:
    """An MCPError that sentry-sdk's MCP integration captured on its way out.

    Class 3 of ``_drop_reason`` (15/12/2026, Sentry MEHAMAKOR-BACKEND-2M, -2S,
    -2T). The integration (``sentry_sdk/integrations/mcp.py``, wrapper around
    each tool/prompt/resource call) captures EVERY exception a handler raises,
    as ``handled: False``. An MCPError is never a bug report, it is the JSON-RPC
    error the server chose to answer with:

    * a client asked for something that does not exist (unknown tool or
      resource, ``services/mcp_sdk.py``; «Method not found» from the SDK).
      Directory crawlers probe exactly this; 26 + 2 + 1 events, no user.
    * a tool crashed. ``mcp_protocol._run_tool`` and ``mcp_sdk.call`` have
      already sent that crash with its real stack through ``logger.exception``
      (LoggingIntegration), so this copy is a twin with the generic text.

    Matched on the integration's own mechanism plus the SDK's class, so an
    ordinary exception inside an MCP request still reports.
    """
    mechanism = value.get("mechanism") or {}
    return (
        mechanism.get("type") == "mcp"
        and value.get("type") == "MCPError"
        and value.get("module") == "mcp.shared.exceptions"
    )


def _what_happened(event: dict[str, Any]) -> list[str]:
    """The error's type and innermost frame, or the log line's format string."""
    values = _exception_values(event)
    if not values:
        logentry = event.get("logentry") or {}
        message = logentry.get("message") or event.get("message") or ""
        return [str(message), str(event.get("logger") or "")]
    innermost = values[-1]
    parts = [str(innermost.get("type") or "")]
    frames = ((innermost.get("stacktrace") or {}).get("frames")) or []
    if frames:
        top = frames[-1]
        parts.append(str(top.get("module") or top.get("filename") or ""))
        parts.append(str(top.get("function") or ""))
        parts.append(str(top.get("lineno") or ""))
    return parts


def _event_fingerprint(event: dict[str, Any]) -> str:
    """Stable grouping key for an event dict. Pure — no DB, no network.

    Built from the same signals Sentry itself groups on, so one Sentry issue
    maps to one budget bucket. For a log event the FORMAT STRING is used
    (``logentry.message``), never the interpolated result — otherwise every
    recipient address would mint a new fingerprint and the cap would never
    bind, which is the failure mode this whole module exists to prevent.
    """
    parts: list[str] = []

    explicit = event.get("fingerprint")
    if isinstance(explicit, (list, tuple)):
        parts.extend(str(p) for p in explicit if p != "{{ default }}")

    parts.extend(_what_happened(event))
    parts.append(str(event.get("transaction") or ""))
    return hashlib.sha1("|".join(parts).encode("utf-8", "replace")).hexdigest()


def _evict_locked(now: float, reserve: int = 0) -> None:
    """Bound ``_burst_state``. Caller MUST hold ``_burst_lock``.

    Trap 3: an in-memory counter with no eviction is a memory leak — a new
    fingerprint per unique error text would grow it without limit. Expired
    buckets go first; if the dict is still at the bound, the oldest windows
    are dropped. Dropping a bucket is SAFE by construction: the fingerprint
    is simply treated as new again, which errs toward reporting.

    ``reserve`` is headroom for a row the caller is about to insert. Without
    it the dict settles one entry ABOVE the bound forever — eviction trims to
    exactly MAX, the caller then inserts, and the next call trims back to MAX
    again. Caught by test_counter_dict_stays_bounded_under_unique_fingerprint_flood,
    which failed at MAX+1 before this parameter existed.
    """
    stale = [
        fp
        for fp, (window_start, _count, noisy_until) in _burst_state.items()
        if now - window_start >= BURST_WINDOW_SECONDS and now >= noisy_until
    ]
    for fp in stale:
        del _burst_state[fp]

    overflow = len(_burst_state) - (MAX_TRACKED_FINGERPRINTS - reserve)
    if overflow > 0:
        oldest = sorted(_burst_state, key=lambda fp: _burst_state[fp][0])[:overflow]
        for fp in oldest:
            del _burst_state[fp]


def _burst_allow(fingerprint: str, now: float | None = None) -> bool:
    """Consume one unit of budget for ``fingerprint``. True => report it.

    Trap 2: pure dict arithmetic under a short lock — no DB, no network, and
    the lock is never held across I/O, because there is none to hold it
    across. This runs inside the request/response cycle.
    """
    now = time.monotonic() if now is None else now
    with _burst_lock:
        # reserve=1: this call may insert a new bucket immediately below.
        _evict_locked(now, reserve=1)
        bucket = _burst_state.get(fingerprint)

        # New fingerprint, or its window has rolled over: this is a FIRST
        # occurrence and is never suppressed (MEH-2114 acceptance criterion).
        if bucket is None or now - bucket[0] >= BURST_WINDOW_SECONDS:
            _burst_state[fingerprint] = [now, 1, 0.0]
            return True

        bucket[1] += 1
        if bucket[1] <= BURST_LIMIT:
            return True

        # Over budget: mark noisy so error_sampler can shed load cheaply on
        # the next events, and drop this one.
        bucket[2] = now + BURST_WINDOW_SECONDS
        return False


def _is_noisy(fingerprint: str, now: float | None = None) -> bool:
    """READ-ONLY: has this fingerprint recently blown its burst cap?

    Deliberately does not increment. sentry-sdk applies the sampler and
    ``before_send`` in an order this module does not verify (the SDK is not
    importable in the CC sandbox — pyproject pins it but nothing installs it
    here), so ALL counting lives in ``_burst_allow`` and the sampler only
    reads. That makes the pair order-independent: whichever runs first, the
    per-fingerprint ceiling is still BURST_LIMIT per window, and the sampler
    can only ever reduce volume further — never raise it.
    """
    # Lock-free read, DELIBERATELY — not an oversight. Under CPython the GIL
    # makes `dict.get` and a list index read atomic, the bucket list is only
    # ever mutated in place (never resized), and a bucket evicted concurrently
    # stays alive through this local reference. The worst outcome is reading a
    # value one event stale, which shifts a SAMPLE RATE and can never affect
    # the hard budget — all of that lives in _burst_allow, under the lock.
    now = time.monotonic() if now is None else now
    bucket = _burst_state.get(fingerprint)
    return bucket is not None and now < bucket[2]


# MEH-4310: request headers that carry a shared secret. sentry-sdk's
# EventScrubber matches exact key names from a fixed list, so these would
# otherwise ride along in `request.headers` on any exception.
SECRET_HEADERS = frozenset({"x-leads-sync-token", "x-edge-secret"})


def _scrub_headers(headers: Any) -> None:
    """A token-carrying Referer is redacted; a shared-secret header is
    dropped (MEH-4310: the SDK's default scrubber does not know it by name)."""
    if not isinstance(headers, dict):
        return
    for key in list(headers):
        if key.lower() == "referer" and isinstance(headers[key], str):
            headers[key] = redact_url_tokens(headers[key])
        elif key.lower() in SECRET_HEADERS:
            headers[key] = "[Filtered]"


def _scrub_event_urls(event: dict[str, Any]) -> None:
    """Strip one-time tokens out of the URLs the SDK itself fills in.

    MEH-2974. `middleware.py` already redacts the two fields WE set — the
    `route` tag and the `request_info` context — but `FastApiIntegration`
    populates `event["request"]["url"]` from the raw ASGI scope, which no
    code of ours passes through. So a path-carried credential
    (`/auth/owner-invite/<token>`, `/claim/<jwt>`, `/registration/<token>`)
    could still reach a third-party processor on any exception or sampled
    trace, beside the redacted copy.

    Raised by the fresh reviewer on PR #4356, where it was explicitly marked
    unverified — the claim is about the SDK's internals, which no reading of
    this file can settle. This closes it without needing to settle it: the
    scrub costs one regex pass whether or not the field was ever populated,
    and `test_sentry_event_url_is_scrubbed` exercises the function against an
    event shaped the way the integration builds one. If the SDK never fills
    that field, this is a no-op; if it does, the token does not leave.

    Mutates in place, and swallows a malformed event rather than raising —
    `before_send` fails open (TRAP 1), and a scrubber that breaks reporting
    is worse than the leak it prevents.
    """
    try:
        request = event.get("request")
        if isinstance(request, dict) and isinstance(request.get("url"), str):
            request["url"] = redact_url_tokens(request["url"])
        if isinstance(event.get("transaction"), str):
            event["transaction"] = redact_url_tokens(event["transaction"])
        # MEH-3273: `?token=` rides in the query string, which the SDK copies
        # verbatim beside the URL; and a page URL carrying a token reaches us
        # again as the Referer of its same-origin /api calls.
        if isinstance(request, dict):
            if isinstance(request.get("query_string"), str):
                request["query_string"] = redact_url_tokens(request["query_string"])
            _scrub_headers(request.get("headers"))
        # Our own `request_info` context (middleware.py) is already redacted
        # at write time; redact again so the event is safe on its own.
        info = (event.get("contexts") or {}).get("request_info")
        if isinstance(info, dict) and isinstance(info.get("url"), str):
            info["url"] = redact_url_tokens(info["url"])
    except Exception:  # noqa: BLE001 — never break reporting over a scrub
        return


def before_send_transaction(
    event: dict[str, Any], hint: dict[str, Any] | None = None
) -> dict[str, Any] | None:
    """Sentry ``before_send_transaction`` hook — URL scrub for traces.

    MEH-3273. ``before_send`` never sees transaction events (sentry-sdk
    2.73.0 ``client.py`` routes ``type == "transaction"`` to this hook
    instead), yet the ASGI integration fills ``request.url`` from the raw
    path on traces too. Without this hook every sampled
    ``GET /auth/owner-invite/<token>`` shipped the live token. Scrub only —
    no budget or drop logic, traces have their own sample rate. Fails open
    (TRAP 1 in ``before_send``): ``_scrub_event_urls`` swallows its own
    errors, and the event is always returned.
    """
    _scrub_event_urls(event)
    return event


def before_send(
    event: dict[str, Any], hint: dict[str, Any] | None = None
) -> dict[str, Any] | None:
    """Sentry ``before_send`` hook. Returns the event, or None to drop it.

    TRAP 1 — FAIL OPEN. Without ``debug=True`` an exception raised inside
    this hook is SILENTLY discarded by the SDK and all reporting dies with
    no signal whatsoever. The entire body is therefore wrapped, and any
    internal failure returns the event UNCHANGED. A broken suppressor must
    degrade to "Sentry as it was before MEH-2114", never to "no Sentry".

    TRAP 2 — RE-ENTRANCY (MEH-2116). The ``logger`` call in the handler below
    is itself captured by sentry-sdk's default ``LoggingIntegration``, which
    calls straight back into this hook. See ``_hook_guard`` for the measured
    cycle. The guard is entered BEFORE the try block so it is still held while
    the fail-open handler logs — that is the only moment re-entry can occur.

    MEH-3515: cron check-ins pass straight through. sentry-sdk calls this hook
    for every non-transaction event, check-ins included, and a check-in has
    none of the signals ``_event_fingerprint`` reads — so every check-in of
    every slug shared ONE bucket, and the burst cap let 3 through per 6 h. The
    watchdog monitor then read «missed» while the job ran on time. Check-ins
    are their own quota category, carry no URL or PII, and are not errors.
    """
    # DO NOT route check-ins through the error budget — MEH-3515.
    if event.get("type") == "check_in":
        return event
    with _hook_guard() as first_entry:
        if not first_entry:
            # Already inside a hook on this thread: return the event UNCHANGED.
            # Consistent with TRAP 1 — degrade to "Sentry as it was before
            # MEH-2114", never to "no Sentry".
            return event
        try:
            _scrub_event_urls(event)
            if _drop_reason(event) is not None:
                return None
            if _burst_allow(_event_fingerprint(event)):
                return event
            return None
        except Exception:  # noqa: BLE001 — see TRAP 1 above
            # Layer 3: WARNING, not ERROR. sentry-sdk's DEFAULT_EVENT_LEVEL is
            # ERROR (integrations/logging.py:29), so a WARNING becomes a
            # breadcrumb rather than a new event. `exc_info=True` keeps the
            # traceback that `.exception()` would have given us.
            logger.warning(
                "Sentry before_send failed; passing event through", exc_info=True
            )
            return event


def error_sampler(event: dict[str, Any], hint: dict[str, Any] | None = None) -> float:
    """Sentry ``error_sampler`` hook. Returns a sample rate in [0.0, 1.0].

    Preferred over a static ``sample_rate`` because a static rate cannot
    tell a first-ever error from the 3,267rd copy of a known loop: at the
    ~0.35 a 5,000/month budget would require, a brand-new production bug
    would have a ~65% chance of never being reported at all.

    Rates:
      * new / rare fingerprint -> 1.0  (acceptance criterion: a FIRST
        occurrence of a NEW fingerprint is never sampled out)
      * fingerprint that has blown its burst cap -> NOISY_SAMPLE_RATE
      * unconditional-drop classes -> 0.0

    Fails open at 1.0 for the same reason ``before_send`` does.

    Re-entrancy: same latch as ``before_send`` — see ``_hook_guard`` (MEH-2116).
    """
    with _hook_guard() as first_entry:
        if not first_entry:
            # Already inside a hook on this thread: fail open at 1.0.
            return 1.0
        try:
            if _drop_reason(event) is not None:
                return 0.0
            if _is_noisy(_event_fingerprint(event)):
                return NOISY_SAMPLE_RATE
            return 1.0
        except Exception:  # noqa: BLE001 — fail open: report rather than lose
            # Layer 3 — see the matching note in before_send.
            logger.warning(
                "Sentry error_sampler failed; sampling at 1.0", exc_info=True
            )
            return 1.0


# MEH-2887: staging shares the production span quota and used ~95% of it.
# Errors are unaffected (error_sampler / before_send own those); only traces
# drop to 1% outside production. Keyed on the existing ENV — no new variable.
PRODUCTION_TRACES_SAMPLE_RATE = 0.1
NON_PRODUCTION_TRACES_SAMPLE_RATE = 0.01


def traces_sample_rate_for(environment: str) -> float:
    """Traces sample rate for a Sentry environment (MEH-2887)."""
    if environment == "production":
        return PRODUCTION_TRACES_SAMPLE_RATE
    return NON_PRODUCTION_TRACES_SAMPLE_RATE


def init_sentry() -> None:
    """Idempotent fail-open Sentry init. Call once at boot.

    No-op when ``BACKEND_SENTRY_DSN`` is unset/empty — the existing
    middleware shim continues to no-op cleanly. Never raises.
    """
    dsn = os.getenv("BACKEND_SENTRY_DSN", "").strip()
    if not dsn:
        logger.info("Sentry disabled (no BACKEND_SENTRY_DSN set)")
        return

    # Release priority (locked in MEH-500 plan): APP_VERSION (explicit
    # operator override) > RAILWAY_GIT_COMMIT_SHA (Railway-injected) >
    # "unknown" (no signal). Mirrors the precedent set by ENV defaults
    # in app/logging_config.py.
    release = (
        os.getenv("APP_VERSION", "").strip()
        or os.getenv("RAILWAY_GIT_COMMIT_SHA", "").strip()
        or "unknown"
    )
    environment = os.getenv("ENV", "development").strip() or "development"

    try:
        import sentry_sdk
        from sentry_sdk.integrations.fastapi import FastApiIntegration

        # MEH-2116 layer 1 — stop the loop at the source.
        #
        # sentry-sdk's default LoggingIntegration captures every stdlib ERROR
        # as an event, INCLUDING the ones this module emits from its own
        # fail-open handlers — which calls straight back into before_send.
        # `_IGNORED_LOGGERS` (integrations/logging.py:61-63) ships with
        # sentry's own loggers only: {"sentry_sdk.errors",
        # "urllib3.connectionpool", "urllib3.connection"}. Every application
        # logger is unprotected by default.
        #
        # The name is DERIVED (`logger.name` == "app.sentry", asserted in
        # tests) rather than written as a literal, because the matching is a
        # flat set-membership test (integrations/logging.py:174,177) — NOT
        # hierarchical (getsentry/sentry-python#511). Naming a parent such as
        # "app" would silently do nothing, and a literal would rot if this
        # module ever moved.
        #
        # Deliberately BEFORE `sentry_sdk.init(...)`: the `logger.exception`
        # in this function's own except handler must already be covered, and
        # `_IGNORED_LOGGERS` is a module-level set read live on each record,
        # so registering it pre-init is effective and persists.
        #
        # Isolated in its own try: an SDK too old to expose `ignore_logger`
        # must not fall through to the outer handler and disable Sentry
        # ENTIRELY — that is the same TRAP 1 failure MEH-2114 forbids. The
        # `_hook_guard` latch (layer 2) still holds if this is skipped.
        try:
            from sentry_sdk.integrations.logging import ignore_logger

            ignore_logger(logger.name)
        except (ImportError, AttributeError):  # pragma: no cover — old SDK only
            logger.warning(
                "Sentry ignore_logger unavailable for %s — "
                "re-entrancy guard (_hook_guard) still applies",
                logger.name,
            )

        init_kwargs: dict[str, Any] = {
            "dsn": dsn,
            "environment": environment,
            "release": release,
            "traces_sample_rate": traces_sample_rate_for(environment),
            "integrations": [FastApiIntegration()],
            # 07/12/2026 (Sapir): never copy a request body into Sentry. The
            # integration read every JSON body up to 10 KB (search text, form
            # fields, MCP tool arguments) into each error event; that is data
            # we do not need to debug and must not send to a third party
            # (privacy-law data minimisation, docs/MCP.md «never the
            # arguments»). Sentry's documented switch. The same integration's
            # pre-handler body read is what hung /api/mcp that day (replay fix:
            # services/mcp_sdk.py).
            "max_request_body_size": "never",
            # Same reason: a stack frame's local variables hold the parsed body
            # (a route's `payload`), so they would carry the same text.
            "include_local_variables": False,
            # MEH-2114 event budget — see the header block for the arithmetic.
            "before_send": before_send,
            # MEH-3273: transactions bypass before_send; scrub them here.
            "before_send_transaction": before_send_transaction,
            "error_sampler": error_sampler,
        }
        try:
            sentry_sdk.init(**init_kwargs)
        except TypeError:
            # MEH-2114: `error_sampler` needs sentry-sdk >= 1.33. pyproject.toml:30
            # pins `sentry-sdk[fastapi]==2.73.0`, which is far past that — but the
            # SDK is NOT installed in the CC sandbox, so this was never verified by
            # import. Without this fallback an unexpected TypeError would fall into
            # the outer handler and disable Sentry ENTIRELY, which is the exact
            # "broken suppressor means no Sentry" failure MEH-2114 forbids.
            # before_send (available since 0.x) still enforces the hard budget.
            logger.warning(
                "Sentry error_sampler rejected by the installed SDK — "
                "retrying without it (burst cap in before_send still applies)"
            )
            init_kwargs.pop("error_sampler")
            sentry_sdk.init(**init_kwargs)
        logger.info(
            "Sentry initialized (environment=%s, release=%s, "
            "burst_cap=%d/%ds, noisy_rate=%s)",
            environment,
            release,
            BURST_LIMIT,
            BURST_WINDOW_SECONDS,
            NOISY_SAMPLE_RATE,
        )
    except Exception:
        # MEH-2116 assessment — KEPT as `.exception()` at ERROR, deliberately.
        # This is a one-hop amplifier, not a cycle: the cycle in before_send
        # exists because the record it emits re-enters THE SAME function. This
        # record reaches before_send (guarded) and stops there — it cannot
        # re-enter init_sentry, which runs once per process at boot and is not
        # reachable from event processing. A boot-time Sentry failure is also
        # exactly the event that must stay at ERROR and keep its traceback.
        # Layer 1 above already suppresses its capture in the common case.
        logger.exception("Sentry init failed (continuing without Sentry)")


# MEH-1533: tag key applied to every background-task capture, so these events
# are filterable in Sentry (`background_task:db_init`) and separable from the
# request-cycle errors FastApiIntegration reports.
BACKGROUND_TASK_TAG = "background_task"


def capture_background_exception(exc: BaseException, *, task: str) -> None:
    """MEH-1533: report an otherwise-swallowed background exception to Sentry.

    Background work — ``startup._init_db_background`` (via ``asyncio.to_thread``)
    and the APScheduler jobs ``startup._run_followup_job`` /
    ``startup._run_watchdog_job`` — runs OUTSIDE the ASGI request cycle, so
    ``FastApiIntegration`` (the only integration configured in
    ``init_sentry`` above) never observes it. Each of those handlers logs via
    structlog and returns, so the failure reaches Railway stdout and nowhere
    else: a ``seed()`` crash that fired on every staging boot produced ZERO
    Sentry events in 90 days (MEH-1530 diagnosis).

    ``LoggingIntegration`` deliberately NOT used to close this: structlog is
    configured with ``logger_factory=structlog.PrintLoggerFactory(sys.stdout)``
    (``app/logging_config.py:84``), which writes straight to stdout and never
    routes through stdlib ``logging`` — so that integration would not see these
    ``log.error`` calls at all.

    Call this BEFORE the structlog ``log.error(..., exc_info=True)`` in the same
    ``except`` block: getsentry/sentry-python#1468 documents a capture that
    FOLLOWS a logging call being dropped by event deduplication.

    Fail-open by construction, mirroring ``init_sentry``: no-ops when
    ``sentry_sdk`` is absent (not installed in the CC sandbox) or uninitialised
    (``BACKEND_SENTRY_DSN`` unset), and never raises — error reporting must not
    escalate a swallowed background error into a boot failure.
    """
    try:
        import sentry_sdk
    except ImportError:  # pragma: no cover — SDK absent (sandbox / minimal install)
        return

    try:
        # SDK 2.x exposes new_scope(); 1.x only push_scope(). Prefer whichever
        # the installed version provides rather than pinning to either.
        scope_factory = getattr(sentry_sdk, "new_scope", None) or getattr(
            sentry_sdk, "push_scope", None
        )
        if scope_factory is None:  # pragma: no cover — neither API present
            # Tag on the global scope so the event stays filterable even on the
            # degraded path (else it would be invisible to the Sentry filter
            # this helper's whole purpose is to make possible).
            sentry_sdk.set_tag(BACKGROUND_TASK_TAG, task)
            sentry_sdk.capture_exception(exc)
            return
        with scope_factory() as scope:
            scope.set_tag(BACKGROUND_TASK_TAG, task)
            sentry_sdk.capture_exception(exc)
    except Exception:  # pragma: no cover — reporting must never raise
        # MEH-2116 assessment — IN SCOPE (this runs at request time, not only
        # at boot: marketing.py:270 and admin_kashrut.py:224 call it inside
        # request handlers). KEPT as `.exception()` at ERROR anyway, for the
        # same structural reason as init_sentry above: one hop, not a cycle.
        # The record it emits is handed to before_send, which is now latched;
        # nothing routes it back into capture_background_exception, so no
        # self-sustaining loop exists here. What DID make it costly — one
        # Sentry event per failed capture — is closed by layer 1, since this
        # record is emitted on the same `app.sentry` logger now ignored.
        # Downgrading it would lose the traceback on the one path that reports
        # otherwise-invisible background failures (MEH-1533), which is a real
        # loss against no measured gain.
        logger.exception("Sentry capture_background_exception failed for task=%s", task)


@contextlib.contextmanager
def one_row(db: "Session", task: str, row: str) -> Iterator[None]:
    """MEH-4467: in a job that handles many rows and commits once, a row that
    raises is undone alone and reported, and the loop goes on. A job that
    commits per row (product_order_sweeper) does not need it.

    `with one_row(db, "task", str(id)):` around the work on one row. An
    email list the caller sends after the commit is added to last, after a
    `db.flush()`, so that a row that was undone mails nobody."""
    try:
        with db.begin_nested():
            yield
    except Exception as exc:  # noqa: BLE001 — reported, and the rest go on
        capture_background_exception(exc, task=task)
        logger.exception("[%s] %s failed; the rest go on", task, row)
