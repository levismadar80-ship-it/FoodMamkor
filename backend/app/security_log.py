"""
Module:   security_log
Purpose:  The log lines that say who signed in and what was refused, so an
          attack or a wrong permission can be found afterwards (ASVS 5.0
          16.3.1, 16.3.2, 16.3.3), and a filter that keeps the tokens some
          links carry out of uvicorn's access log (16.2.5).
Does:     `refused` on every 403 and 429 and on a failed sign-in (401);
          `session_opened` when a session opens. JSON in production, one line each:
          `event`, `status`, `method`, `route`, `user_id`, `request_id`.
Does NOT: log an email, a name, a phone, an IP or the address as sent. The
          route is its template (`/orders/{order_id}`), never the filled one.
          An ordinary 401 (an expired token, a page opened signed out) is not
          a refusal worth a line: every visit makes some.
Related:  app/middleware.py::record_request_metrics (the caller of
          `log_refusal`) · app/routers/auth.py::issue_session (of
          `log_session_opened`) · app/logging_config.py (installs the filter) ·
          app/utils/pii.py::redact_url_tokens (the one list of token links) ·
          docs/LOGGING.md «Security events».
History:  MEH-4861 (creation, 26/12/2026).
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from uuid import UUID

import structlog
from fastapi import Request
from fastapi.responses import Response

from app.utils.pii import redact_url_tokens

log = structlog.get_logger("mehamakor.security")

# Refreshing a session and signing out run on their own in the browser; a 401
# there is an old tab, not someone trying to get in.
_NOT_A_SIGN_IN = ("/auth/refresh", "/auth/logout")


# `scope["path"]`, not `request.url`: Starlette rebuilds the url from the Host
# header, which the caller writes (CVE-2026-48710, CVE-2026-54282).


def _is_failed_sign_in(request: Request, response: Response) -> bool:
    """An expired token is told apart by the challenge `get_current_user` puts
    on its 401; a sign-in route puts none. What the caller sent does not count:
    a made-up Authorization header must not hide a guessed password."""
    path = request.scope["path"]
    return (
        response.status_code == 401
        and request.method == "POST"
        and "/auth/" in path
        and not path.endswith(_NOT_A_SIGN_IN)
        and "www-authenticate" not in response.headers
    )


def _route_template(request: Request) -> str:
    """`/orders/{order_id}`; the redacted path when no route was reached."""
    route = request.scope.get("route")
    template = getattr(route, "path", None)
    return template or str(redact_url_tokens(request.scope["path"]))


def log_refusal(
    request: Request,
    response: Response,
    user_id_of: Callable[[Request], str | None],
) -> None:
    """One line for an answer that refused someone; nothing for the rest.
    The token is read (`user_id_of`) only when there is a line to write."""
    status = response.status_code
    if status not in (403, 429) and not _is_failed_sign_in(request, response):
        return
    # Set by /auth/login once the address is found: a wrong password carries no
    # token, and without it the line could not say which account is attacked.
    tried = getattr(request.state, "sign_in_user_id", None)
    log.warning(
        "refused",
        status=status,
        method=request.method,
        route=_route_template(request),
        user_id=_account_id(tried or user_id_of(request)),
        request_id=response.headers.get("x-request-id"),
    )


def _account_id(value: str | None) -> str | None:
    """An account id, or nothing. A newsletter link is signed with the same key
    and its `sub` is an email address; sent as a bearer it must not be logged."""
    try:
        return str(UUID(value)) if value else None
    except ValueError:
        return None


def log_session_opened(user_id: object, role: object) -> None:
    log.info("session_opened", user_id=str(user_id), role=str(role))


class AccessLogTokenFilter(logging.Filter):
    """Replaces a token in the address uvicorn is about to print.

    uvicorn logs `'%s - "%s %s HTTP/%s" %d'` with the address third in
    `record.args` (uvicorn/protocols/http/h11_impl.py), and its formatter
    unpacks exactly five, so the shape is kept. Never drops a line."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple):
            record.args = tuple(
                redact_url_tokens(a) if isinstance(a, str) else a for a in args
            )
        return True


def install_access_log_filter() -> None:
    """On the logger, not a handler: uvicorn adds its handlers before it
    imports the app, and a filter on the logger holds for any of them."""
    logger = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, AccessLogTokenFilter) for f in logger.filters):
        logger.addFilter(AccessLogTokenFilter())
