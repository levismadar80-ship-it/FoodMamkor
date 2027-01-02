"""
Module:   credential_probes
Purpose:  Ask WhatsApp Cloud API and Resend, on a schedule, whether the keys
          the product sends with still work, so a dead or missing key is seen
          by the uptime cron within the hour and not by a business that never
          got its order message.
Touches:  Meta Graph API (one read of the phone-number object), Resend API
          (one read of the domain list), Sentry (one throttled event per
          failure code). Sends no message and no email.
Does NOT: send anything, renew a token, or change how whatsapp.py / email.py
          fail open (they still return False and log ERROR). The routes live
          in routers/health.py; this module only answers (status, body).
Related:  backend/app/routers/health.py (/health/places, /health/ai: same
          shape), backend/app/services/whatsapp.py:137 (_graph_api_base),
          backend/app/services/outbound_guard.py:36 (is_production),
          .github/workflows/uptime.yml (the cron that calls the routes).
History:  MEH-4132 (creation, 01/12/2026: the staging WhatsApp token expired
          and was found by hand; nothing asked Meta or Resend on a schedule);
          MEH-4467 (30/12/2026: says when Meta moved us to another version;
          01/01/2027: asks whatsapp.GRAPH_VERSION, no longer the env var).
"""

from __future__ import annotations

import logging
import time
from collections.abc import Callable
from typing import Any

import httpx

from app.config import settings
from app.services.outbound_guard import is_production
from app.services.whatsapp import GRAPH_BASE, GRAPH_VERSION

log = logging.getLogger(__name__)

PROBE_TIMEOUT_SECONDS = 5.0
# MEH-4132: each provider is asked at most once per window per process, however
# many IPs hit the route. The uptime cron runs every 30 minutes, so 10 minutes
# keeps every cron tick fresh while a hammered route never reaches Meta/Resend.
PROBE_CACHE_SECONDS = 600.0
REPORT_WINDOW_SECONDS = 600.0

RESEND_DOMAINS_URL = "https://api.resend.com/domains"
# Graph error code for an expired, revoked or malformed access token.
GRAPH_TOKEN_ERROR_CODE = 190
# Meta names the version that really answered in this header. Once a version is
# retired it answers with a newer one by itself, so the two differ (MEH-4467).
GRAPH_VERSION_HEADER = "facebook-api-version"
VERSION_MOVED = "version_moved"

Result = tuple[int, dict[str, Any]]

_cache: dict[str, tuple[float, Result]] = {}
_last_report_at: dict[tuple[str, str], float] = {}


def _not_configured() -> Result:
    """Missing config is an outage on production (the product fails open and
    nobody would know) and a normal state everywhere else."""
    if is_production():
        return 503, {"status": "error", "code": "missing_config"}
    return 200, {"status": "disabled"}


def json_dict(resp: httpx.Response) -> dict[str, Any] | None:
    """The JSON object in the body, or None (not JSON, or not an object).

    A 2xx with no JSON object is not the provider: a captive page or a proxy
    answering 200 HTML must not read as a working key."""
    try:
        body = resp.json()
    except Exception:  # noqa: BLE001 — a non-JSON body is read as None
        return None
    return body if isinstance(body, dict) else None


def whatsapp_probe() -> Result:
    """(http status, body) for GET /health/whatsapp. Never raises.

    disabled — not configured, outside production (200).
    ok       — Graph returned our phone-number object (an `id`) for the
               token (200). With code `version_moved` when Meta answered with
               another version than the one we ask for: messages still go out,
               so it is no outage, but the route reports it.
    error    — missing_config (production only), token_invalid (Graph code
               190), graph_<code> for any other Graph error, graph_unknown
               when the answer is not a Graph object, or the exception class
               when Meta did not answer (503). Never the token.
    """
    phone_id = settings.whatsapp_phone_number_id
    token = settings.whatsapp_access_token
    if not (phone_id and token):
        return _not_configured()
    url = f"{GRAPH_BASE}/{phone_id}"
    try:
        resp = httpx.get(
            url,
            params={"fields": "id"},
            headers={"Authorization": f"Bearer {token}"},
            timeout=PROBE_TIMEOUT_SECONDS,
        )
    except Exception as exc:  # noqa: BLE001 — a health probe reports, never raises
        return 503, {"status": "error", "http": None, "code": type(exc).__name__}
    body = json_dict(resp) or {}
    error = body.get("error")
    if 200 <= resp.status_code < 300 and not isinstance(error, dict) and body.get("id"):
        served = resp.headers.get(GRAPH_VERSION_HEADER)
        if served and served != GRAPH_VERSION:
            return 200, {
                "status": "ok",
                "code": VERSION_MOVED,
                "asked": GRAPH_VERSION,
                "served": served,
            }
        return 200, {"status": "ok"}
    graph_code = error.get("code") if isinstance(error, dict) else None
    if graph_code == GRAPH_TOKEN_ERROR_CODE:
        code = "token_invalid"
    elif graph_code is None:
        code = "graph_unknown"
    else:
        code = f"graph_{graph_code}"
    return 503, {"status": "error", "http": resp.status_code, "code": code}


def email_probe() -> Result:
    """(http status, body) for GET /health/email. Never raises.

    ok       — Resend accepted the key (200). A sending-only key answers 401
               `restricted_api_key` to a read: that still proves the key
               authenticated, so it counts as ok. It cannot tell whether the
               sending domain is still verified; this probe checks the key only.
               A 429 also counts as ok, with code `rate_limited`: a rate limit
               says nothing about the key, and a red on it would open a false
               uptime issue. The next window asks again.
    error    — missing_config (production only), token_invalid (401/403),
               not_json (a 2xx that is not Resend), http_<status>, or the
               exception class (503). Never the key.
    """
    api_key = settings.resend_api_key
    if not api_key:
        return _not_configured()
    try:
        resp = httpx.get(
            RESEND_DOMAINS_URL,
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=PROBE_TIMEOUT_SECONDS,
        )
    except Exception as exc:  # noqa: BLE001 — a health probe reports, never raises
        return 503, {"status": "error", "http": None, "code": type(exc).__name__}
    body = json_dict(resp)
    if 200 <= resp.status_code < 300 and body is not None:
        return 200, {"status": "ok"}
    if resp.status_code == 429:
        return 200, {"status": "ok", "code": "rate_limited"}
    name = (body or {}).get("name")
    if resp.status_code == 401 and name == "restricted_api_key":
        return 200, {"status": "ok"}
    if 200 <= resp.status_code < 300:
        code = "not_json"
    elif resp.status_code in (401, 403):
        code = "token_invalid"
    else:
        code = f"http_{resp.status_code}"
    return 503, {"status": "error", "http": resp.status_code, "code": code}


def cached(name: str, probe: Callable[[], Result]) -> Result:
    """probe() at most once per PROBE_CACHE_SECONDS per process."""
    now = time.monotonic()
    hit = _cache.get(name)
    if hit is not None and now - hit[0] < PROBE_CACHE_SECONDS:
        return hit[1]
    result = probe()
    _cache[name] = (now, result)
    return result


def report(name: str, body: dict[str, Any]) -> None:
    """One Sentry issue per (provider, code), throttled per process. Never raises."""
    code = str(body.get("code"))
    key = (name, code)
    now = time.monotonic()
    last = _last_report_at.get(key)
    if last is not None and now - last < REPORT_WINDOW_SECONDS:
        return
    _last_report_at[key] = now
    log.warning("[health/%s] %s", name, body)
    try:
        import sentry_sdk  # noqa: PLC0415 — optional at import time, like health.py

        with sentry_sdk.new_scope() as scope:
            scope.set_tag("credential_probe", name)
            scope.set_tag("credential_probe_code", code)
            scope.fingerprint = ["credential-health", name, code]
            if code == VERSION_MOVED:
                text = f"{name}: we ask Graph {body['asked']} and Meta answers with {body['served']}"
            else:
                text = f"{name} credentials are not working: {code}"
            sentry_sdk.capture_message(text, level="error")
    except Exception:  # pragma: no cover — reporting must never raise
        log.debug("[health/%s] report to Sentry failed", name)
