"""Health endpoints — MEH-483.

Three surfaces, single owner (workflow.md "two parallel mechanisms" rule):

- ``GET /health/liveness``   — process check, no DB call. 200 always when
  the worker is up. Cheap; safe for k8s/Railway liveness probes.
- ``GET /health/readiness``  — DB SELECT 1 + lifespan ``db_init_status`` +
  alembic head probe. 200 when ready to serve traffic, 503 otherwise.
- ``GET /health`` (alias)    — backwards-compat. Preserves the pre-MEH-483
  shape ``{"status":"ok","db_init":<state>}`` for existing callers and
  tests (``tests/test_lifespan_init.py:29`` polls this field). The Railway
  deploy healthcheck polls ``/health/readiness`` (``healthcheck`` in
  ``.railway/railway.ts``), not this alias.
"""

from typing import Any
import logging
import os
import time

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from app.config import ai_fast_request_kwargs, settings
from app.database import engine
from app.rate_limit import limiter
from app.services import credential_probes

router = APIRouter()
log = logging.getLogger(__name__)

# MEH-2482 — the same Places API (New) endpoint the browser's AddressSearch
# calls (frontend/lib/places.js). The probe must make the call the product
# makes, with the key the product has, or a green here says nothing.
_PLACES_AUTOCOMPLETE_URL = "https://places.googleapis.com/v1/places:autocomplete"
_PLACES_PROBE_INPUT = "תל אביב"
_PLACES_PROBE_TIMEOUT_SECONDS = 5.0


def _places_probe() -> tuple[int, dict[str, Any]]:
    """(http status to return, body) for GET /health/places.

    Three outcomes, never an exception:
      disabled — no server key configured; the feature is dormant and that is
                 not a failure (200).
      ok       — Google answered 2xx (200).
      error    — Google answered non-2xx, or did not answer (503). The body
                 carries Google's status word (PERMISSION_DENIED,
                 RESOURCE_EXHAUSTED, …) so the alert names the cause, and
                 nothing else: never the key, never the raw body.

    Why a server-side key probe for a browser-side feature: the browser key
    and the server key live in the same Google Cloud project, and the failure
    that took AddressSearch down on 28/10/2026 (trial ended → billing off)
    is project-wide. A probe on either key catches it. The server key is the
    one a cron can exercise without a browser.
    """
    api_key = settings.google_places_api_key
    if not api_key:
        return 200, {"status": "disabled"}
    try:
        resp = httpx.post(
            _PLACES_AUTOCOMPLETE_URL,
            headers={
                "Content-Type": "application/json",
                "X-Goog-Api-Key": api_key,
                # MEH-2482: the project's one key is restricted by HTTP referrer.
                # Sending the site's own origin makes the probe pass the gate the
                # browser passes — and fail it when that origin is missing from
                # the allow-list (28/10: mehamakor.co.il was absent, only
                # *.mehamakor.online was listed). Without it, a referrer-locked
                # key answers 403 here on every run and the alert means nothing.
                "Referer": settings.frontend_url.rstrip("/") + "/",
            },
            json={
                "input": _PLACES_PROBE_INPUT,
                "includedRegionCodes": ["il"],
                "languageCode": "he",
            },
            timeout=_PLACES_PROBE_TIMEOUT_SECONDS,
        )
    except Exception as exc:  # noqa: BLE001 — a health probe reports, never raises
        return 503, {"status": "error", "http": None, "code": type(exc).__name__}
    if 200 <= resp.status_code < 300:
        return 200, {"status": "ok"}
    # A body that is not JSON, or not Google's shape, is still an error.
    error = (credential_probes.json_dict(resp) or {}).get("error")
    status = error.get("status") if isinstance(error, dict) else None
    code = str(status or "unknown")
    return 503, {"status": "error", "http": resp.status_code, "code": code}


# MEH-2482 review finding: the endpoint is public and rate-limited per IP, so
# during an outage a hammered probe could turn one incident into thousands of
# Sentry events. One report per process per window is all the alert needs.
_REPORT_WINDOW_SECONDS = 600
# None = never reported. Not 0.0: time.monotonic() is seconds since boot, and on a
# fresh CI runner that is < 600, so `now - 0.0 < window` read as "already sent".
_last_places_report_at: float | None = None


def _report_places_error(body: dict[str, Any]) -> None:
    """One Sentry issue per Google status word, so the alert rule fires on the
    first failure and the next occurrences group under it. Throttled to one
    event per `_REPORT_WINDOW_SECONDS` per process. Never raises."""
    global _last_places_report_at  # noqa: PLW0603 — a process-local throttle, nothing else
    now = time.monotonic()
    if (
        _last_places_report_at is not None
        and now - _last_places_report_at < _REPORT_WINDOW_SECONDS
    ):
        return
    _last_places_report_at = now
    try:
        import sentry_sdk  # noqa: PLC0415 — optional at import time, like moderation_fail_open

        scope_factory = getattr(sentry_sdk, "new_scope", None) or getattr(
            sentry_sdk, "push_scope", None
        )
        if scope_factory is None:  # pragma: no cover
            return
        with scope_factory() as scope:
            scope.set_tag("places_probe_code", str(body.get("code")))
            scope.set_tag("places_probe_http", str(body.get("http")))
            scope.fingerprint = ["places-health", str(body.get("code"))]
            sentry_sdk.capture_message(
                f"Google Places key is not answering: {body.get('code')}",
                level="error",
            )
    except Exception:  # pragma: no cover — reporting must never raise
        log.debug("[health/places] report to Sentry failed")


@router.get("/health/places", response_model=None)
@limiter.limit("10/minute")
def places_health(request: Request) -> dict[str, Any] | JSONResponse:
    """MEH-2482 — is the Google Places key answering right now?

    Unauthenticated so a cron (docs/ci/places-health-probe.patch.md) or an
    uptime monitor can hit it; rate-limited so it cannot be used to spend the
    key's quota, and asked of Google once in 10 minutes however many ask us
    (MEH-4900). 503 is the alerting signal.
    """
    status, body = credential_probes.cached("places", _places_probe)
    if status != 200:
        log.warning("[health/places] %s", body)
        _report_places_error(body)
    return JSONResponse(status_code=status, content=body)


# MEH-AIHEALTH — the AI features fail open: when the Anthropic client cannot be
# built or cannot answer, chat, moderation, bio writing, menu reading and risk
# scoring all fall back to "offline" with no 5xx. The anthropic 2.x bump
# (#5154) showed how: the SDK rejected our http_client at construction, every
# factory caught the TypeError, and every mocked test stayed green. This probe
# builds the client exactly as the product does (make_anthropic_client) and
# makes two real calls, so a cron sees the breakage: list models (free), then
# one output token from the fast model, because listing models also answers when
# the prepaid credit is used up and every paid call is refused (MEH-4467).
# Throttle per (stage, code), so a different failure inside the window still
# reports. The result cache keeps Anthropic at ≤ 1 probe call a minute however
# many IPs hit the route: at most a few cents a month.
_last_ai_report_at: dict[tuple[str, str], float] = {}
_AI_PROBE_CACHE_SECONDS = 60.0
_ai_probe_cache: tuple[float, tuple[int, dict[str, Any]]] | None = None


def _paid_call_refusal(client: Any) -> str | None:
    """Why the API refuses a paid call, or None. A busy moment (429, 5xx, a
    timeout) is not a refusal: the product's own calls retry it."""
    try:
        client.messages.create(
            **ai_fast_request_kwargs(),
            max_tokens=1,
            messages=[{"role": "user", "content": "1"}],
        )
    except Exception as exc:  # noqa: BLE001 — a health probe reports, never raises
        status = getattr(exc, "status_code", None)
        # Documented as 402 billing_error; in practice an empty balance answers
        # 400 «Your credit balance is too low».
        if status == 402 or "credit balance" in str(exc).lower():
            return "CreditUsedUp"
        if status in (400, 401, 403, 404):
            return type(exc).__name__
    return None


def _ai_probe() -> tuple[int, dict[str, Any]]:
    """(http status, body) for GET /health/ai. Never raises.

    disabled — no ANTHROPIC_API_KEY; AI is off by configuration (200).
    ok       — the client was built and the API answered (200).
    error    — the client could not be built (stage "init"), or the API did
               not answer (stage "call"), or a paid call is refused (stage
               "paid_call"; code "CreditUsedUp" when the credit ran out) (503).
               The body never carries the key or a message body.
    """
    if not settings.anthropic_api_key:
        return 200, {"status": "disabled"}
    from app.services.moderation_common import make_anthropic_client  # noqa: PLC0415

    client = make_anthropic_client("[health/ai]")
    if client is None:
        return 503, {"status": "error", "stage": "init", "code": "ClientInitFailed"}
    try:
        probe = client.with_options(
            timeout=_PLACES_PROBE_TIMEOUT_SECONDS, max_retries=0
        )
        probe.models.list(limit=1)
        refused = _paid_call_refusal(probe)
        if refused:
            return 503, {"status": "error", "stage": "paid_call", "code": refused}
    except Exception as exc:  # noqa: BLE001 — a health probe reports, never raises
        return 503, {"status": "error", "stage": "call", "code": type(exc).__name__}
    finally:
        try:
            client.close()
        except Exception as exc:  # noqa: BLE001 — closing must not change the answer
            log.warning("[health/ai] client close failed: %s", type(exc).__name__)
    return 200, {"status": "ok"}


def _ai_probe_cached() -> tuple[int, dict[str, Any]]:
    """_ai_probe() at most once per _AI_PROBE_CACHE_SECONDS per process."""
    global _ai_probe_cache  # noqa: PLW0603 — a process-local cache, nothing else
    now = time.monotonic()
    if (
        _ai_probe_cache is not None
        and now - _ai_probe_cache[0] < _AI_PROBE_CACHE_SECONDS
    ):
        return _ai_probe_cache[1]
    result = _ai_probe()
    _ai_probe_cache = (now, result)
    return result


def _report_ai_error(body: dict[str, Any]) -> None:
    """One Sentry issue per failure stage + code, throttled like the Places one."""
    key = (str(body.get("stage")), str(body.get("code")))
    now = time.monotonic()
    last = _last_ai_report_at.get(key)
    if last is not None and now - last < _REPORT_WINDOW_SECONDS:
        return
    _last_ai_report_at[key] = now
    try:
        import sentry_sdk  # noqa: PLC0415

        scope_factory = getattr(sentry_sdk, "new_scope", None) or getattr(
            sentry_sdk, "push_scope", None
        )
        if scope_factory is None:  # pragma: no cover
            return
        with scope_factory() as scope:
            scope.set_tag("ai_probe_stage", str(body.get("stage")))
            scope.set_tag("ai_probe_code", str(body.get("code")))
            scope.fingerprint = [
                "ai-health",
                str(body.get("stage")),
                str(body.get("code")),
            ]
            sentry_sdk.capture_message(
                f"Anthropic client is not working ({body.get('stage')}): {body.get('code')}",
                level="error",
            )
    except Exception:  # pragma: no cover — reporting must never raise
        log.debug("[health/ai] report to Sentry failed")


@router.get("/health/ai", response_model=None)
@limiter.limit("10/minute")
def ai_health(request: Request) -> dict[str, Any] | JSONResponse:
    """Is the Anthropic client buildable and answering right now?

    Unauthenticated so the uptime cron can hit it; rate-limited, and the call
    it makes spends no tokens. 503 is the alerting signal.
    """
    status, body = _ai_probe_cached()
    if status != 200:
        log.warning("[health/ai] %s", body)
        _report_ai_error(body)
    return JSONResponse(status_code=status, content=body)


# MEH-4132 — WhatsApp and email fail open (services/whatsapp.py:9,
# services/email.py): a dead key sends nothing and the visitor still reads
# «נשלח». These two let the uptime cron ask the providers directly. The probes,
# their cache and their Sentry report live in services/credential_probes.py.
@router.get("/health/whatsapp", response_model=None)
@limiter.limit("10/minute")
def whatsapp_health(request: Request) -> dict[str, Any] | JSONResponse:
    """Does Meta still accept the WhatsApp access token? Sends no message."""
    status, body = credential_probes.cached(
        "whatsapp", credential_probes.whatsapp_probe
    )
    if status != 200 or body.get("code") == credential_probes.VERSION_MOVED:
        credential_probes.report("whatsapp", body)
    return JSONResponse(status_code=status, content=body)


@router.get("/health/email", response_model=None)
@limiter.limit("10/minute")
def email_health(request: Request) -> dict[str, Any] | JSONResponse:
    """Does Resend still accept the API key? Sends no email."""
    status, body = credential_probes.cached("email", credential_probes.email_probe)
    if status != 200:
        credential_probes.report("email", body)
    return JSONResponse(status_code=status, content=body)


def _read_alembic_head() -> str | None:
    """Return current alembic revision, or ``None`` if the table is absent.

    Tests bootstrap via ``Base.metadata.create_all`` (conftest.py:42), so
    ``alembic_version`` won't exist there. That is informational, not a
    readiness failure — return ``None`` and let the caller decide.
    """
    try:
        with engine.connect() as conn:
            row = conn.execute(text("SELECT version_num FROM alembic_version")).first()
            return row[0] if row else None
    except ProgrammingError:
        return None  # no such table
    except Exception as exc:  # noqa: BLE001 — informational, readiness goes on
        log.warning("[health] alembic_version not read: %s", type(exc).__name__)
        return None


def _db_select_1_ok() -> tuple[bool, str | None]:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True, None
    except Exception as exc:  # noqa: BLE001 — readiness reports the class
        return False, type(exc).__name__


@router.get("/health/liveness")
@router.head("/health/liveness")
def liveness() -> dict[str, Any]:
    return {"status": "alive"}


@router.get("/health/readiness", response_model=None)
@router.head("/health/readiness", response_model=None)
# DO NOT add a rate limit here: the deploy healthcheck polls it, and a 429 is a
# failed deploy (test_meh1979). db_bulkhead.py bounds what it asks the database.
def readiness(request: Request) -> dict[str, Any] | JSONResponse:
    db_state = getattr(request.app.state, "db_init_status", "not_scheduled")

    ok, db_err = _db_select_1_ok()
    if not ok:
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "reason": f"db_unreachable:{db_err}"},
        )

    if db_state == "failed":
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "reason": "db_init_failed"},
        )
    if db_state == "initializing":
        return JSONResponse(
            status_code=503,
            content={"status": "not_ready", "reason": "db_init_pending"},
        )

    rev = _read_alembic_head()
    return {
        "status": "ready",
        "migrations": rev or "unknown",
        "db_init": db_state,
    }


def _env_first(*names: str) -> str:
    """First non-empty env var among ``names``, else ``"unknown"``.

    MEH-1596: never raises and never introduces a new env var — it reads only
    what Railway already injects. A missing value is reported as ``"unknown"``
    because a health endpoint that 500s is worse than one that says it does
    not know.
    """
    for name in names:
        value = os.getenv(name)
        if value:
            return value.strip()
    return "unknown"


def _version_block(request: Request) -> dict[str, Any]:
    """The four MEH-1596 boot facts. Exactly four keys — see the test.

    ``booted_at`` and ``alembic_head`` are read from ``app.state``, written
    once during lifespan (app/startup.py). ``getattr`` defaults cover the case
    where the lifespan never ran — a bare ``TestClient(app)`` does not fire
    startup events — so this stays 200 rather than raising AttributeError.

    Public surface: /health is unauthenticated, so this carries a commit SHA,
    a branch name, a revision id and a timestamp, and nothing else. No env
    dump, no DATABASE_URL, no file paths.
    """
    return {
        "git_sha": _env_first("GIT_SHA", "RAILWAY_GIT_COMMIT_SHA"),
        "git_branch": _env_first("GIT_BRANCH", "RAILWAY_GIT_BRANCH"),
        "alembic_head": getattr(request.app.state, "alembic_head", "unknown"),
        "booted_at": getattr(request.app.state, "booted_at", "unknown"),
    }


# MEH-1750: two decorators, not one `api_route(methods=["GET", "HEAD"])`.
# FastAPI emits ONE OpenAPI operation per method, but derives the operationId
# from the ROUTE — and its default `generate_unique_id` suffixes with
# `list(route.methods)[0]`. A single route carrying both methods therefore
# produced the SAME operationId twice, which makes /openapi.json invalid for
# every consumer (Swagger UI, any client generator), not just for us. Found via
# MEH-1748's codegen spike: `orval --client zod` derives export names from
# operationId and emitted a duplicate symbol, so the generated module did not
# compile. Explicit `operation_id=` rather than relying on the default, so the
# two ids are stated in the file instead of falling out of set iteration order.
# The sibling routes at :52-53 and :58-59 already used this stacked shape; this
# route was the only `api_route` in the file.
# DO NOT merge these back into one decorator — the duplicate returns silently
# (FastAPI only warns; the document still serves).
@router.get("/health", operation_id="health_alias_get")
@router.head("/health", operation_id="health_alias_head")
def health_alias(request: Request) -> dict[str, Any]:
    """Backwards-compat alias. Pre-MEH-483 shape preserved verbatim.

    The Railway deploy healthcheck polls ``/health/readiness``
    (``.railway/railway.ts``), not this alias.

    MEH-1596: additive only. ``status`` and ``db_init`` keep their exact names,
    positions and value types — existing callers and
    ``tests/test_lifespan_init.py:29`` depend on ``db_init``. The new
    ``version`` object is appended, never interleaved, and adds no DB query:
    both DB-derived values were resolved once at startup.
    """
    db_state = getattr(request.app.state, "db_init_status", "not_scheduled")
    return {"status": "ok", "db_init": db_state, "version": _version_block(request)}
