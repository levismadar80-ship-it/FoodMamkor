"""
Module:   problem_details
Purpose:  An agent that asks for `Accept: application/problem+json` gets every
          4xx error as an RFC 9457 problem document (type, title, status,
          detail) instead of FastAPI's `{"detail": ...}`, so one parser reads
          every error of the API.
Does NOT: change the answer of a client that does not ask for it (the site,
          the apps and every existing test read `{"detail": ...}`), or touch
          a 500 (ServerErrorMiddleware answers it, outside the handlers here).
          The Hebrew text stays: `detail` is the same sentence a person reads.
Related:  backend/app/api_errors.py (`{code, message, params}` → `code` and
          `params` extension members) · middleware.py install_middlewares.
History:  MEH-2109 (agent readiness, Sapir 10/12/2026); MEH-4467 (the rate
          limiter's 429 carries a `detail` like every other refusal).
"""

from __future__ import annotations

import json
import math
from http import HTTPStatus
from typing import Any

from fastapi.exception_handlers import (
    http_exception_handler,
    request_validation_exception_handler,
)
from fastapi.exceptions import RequestValidationError
from slowapi import _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from starlette.exceptions import HTTPException
from starlette.requests import Request
from starlette.responses import JSONResponse, Response

from app.api_errors import api_error_detail
from app.rate_limit import refused_wait
from app.validation_messages import in_hebrew

PROBLEM_JSON = "application/problem+json"
# Headers of the original answer that describe its body, not the error.
_BODY_HEADERS = ("content-length", "content-type")
# The longest wait, in seconds, that each sentence is still true for.
_MINUTES_WAIT = 10 * 60
_HOUR_WAIT = 60 * 60


def wants_problem(request: Request) -> bool:
    """True when Accept names problem+json with a non-zero q (RFC 9110 §12.5.1)."""
    for part in request.headers.get("accept", "").lower().split(","):
        media, *params = (p.strip() for p in part.split(";"))
        if media != PROBLEM_JSON:
            continue
        q = next((p[2:] for p in params if p.startswith("q=")), "1")
        try:
            return float(q) > 0
        except ValueError:
            return False
    return False


def _title(status: int) -> str:
    try:
        return HTTPStatus(status).phrase
    except ValueError:
        return "Error"


def problem_body(status: int, detail: Any) -> dict[str, Any]:
    """RFC 9457 §3: `detail` is a string; anything richer goes in extension
    members. `{code, message, params}` (api_errors) keeps its code and params;
    a validation list goes under `errors`."""
    problem: dict[str, Any] = {
        "type": "about:blank",
        "title": _title(status),
        "status": status,
    }
    if isinstance(detail, str):
        problem["detail"] = detail
    elif isinstance(detail, dict) and isinstance(detail.get("message"), str):
        problem["detail"] = detail["message"]
        for key in ("code", "params"):
            if key in detail:
                problem[key] = detail[key]
    elif isinstance(detail, list) and status == 422:
        problem["detail"] = "Request validation failed."
        problem["errors"] = detail
    elif detail is not None:
        problem["detail"] = json.dumps(detail, ensure_ascii=False)
    return problem


def as_problem(request: Request, response: Response) -> Response:
    """The same answer as a problem document, when the client asked for one."""
    if not wants_problem(request) or response.status_code < 400:
        return response
    if not response.headers.get("content-type", "").startswith("application/json"):
        return response
    try:
        payload = json.loads(bytes(response.body))
    except ValueError:
        return response
    if isinstance(payload, dict):
        # slowapi's 429 answers `{"error": ...}`; everything else `{"detail": ...}`.
        detail = payload.get("detail", payload.get("error"))
    else:
        detail = payload
    headers = {
        k: v for k, v in response.headers.items() if k.lower() not in _BODY_HEADERS
    }
    # The same URL now has two bodies: a shared cache must key on Accept.
    vary = [v.strip() for v in headers.pop("vary", "").split(",") if v.strip()]
    if "accept" not in {v.lower() for v in vary}:
        vary.append("Accept")
    headers["Vary"] = ", ".join(vary)
    return JSONResponse(
        problem_body(response.status_code, detail),
        status_code=response.status_code,
        headers=headers,
        media_type=PROBLEM_JSON,
    )


async def http_error(request: Request, exc: Exception) -> Response:
    assert isinstance(exc, HTTPException)
    return as_problem(request, await http_exception_handler(request, exc))


def _printable(value: Any) -> Any:
    """`NaN` and `1e999` as text. Python reads them from a JSON body, and the
    refusal quotes what was sent: JSON cannot write them, so it was a 500
    (Refs MEH-4467)."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: _printable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_printable(item) for item in value]
    return value


async def validation_error(request: Request, exc: Exception) -> Response:
    assert isinstance(exc, RequestValidationError)
    # MEH-4443: Pydantic's own checks answer in English; the site prints `msg`.
    hebrew = RequestValidationError(
        [
            error | {"input": _printable(error.get("input"))}
            if "input" in error
            else error
            for error in in_hebrew(exc.errors())
        ],
        body=exc.body,
    )
    return as_problem(
        request, await request_validation_exception_handler(request, hebrew)
    )


def _wait_detail(wait: int) -> dict[str, Any]:
    """The sentence for a wait of this many seconds; never one that sends the
    person back too early."""
    if wait <= _MINUTES_WAIT:
        return api_error_detail(
            "rate_limited", "יותר מדי ניסיונות. נסו שוב בעוד כמה דקות."
        )
    if wait <= _HOUR_WAIT:
        return api_error_detail(
            "rate_limited_hour", "יותר מדי ניסיונות. נסו שוב בעוד שעה."
        )
    return api_error_detail("rate_limited_day", "יותר מדי ניסיונות. נסו שוב מחר.")


def rate_limited(request: Request, exc: Exception) -> Response:
    """slowapi answers `{"error": ...}` alone, and every form reads `detail`:
    the person saw «something went wrong, try again» and tried again at once.
    The coded `detail` goes next to it (Refs MEH-4467)."""
    assert isinstance(exc, RateLimitExceeded)
    response = _rate_limit_exceeded_handler(request, exc)
    if wants_problem(request):
        return as_problem(request, response)
    assert exc.limit is not None  # slowapi sets it on every refusal
    detail = _wait_detail(refused_wait(request, exc.limit.limit.get_expiry()))
    return JSONResponse(
        json.loads(bytes(response.body)) | {"detail": detail},
        status_code=response.status_code,
        headers={
            k: v for k, v in response.headers.items() if k.lower() not in _BODY_HEADERS
        },
    )
