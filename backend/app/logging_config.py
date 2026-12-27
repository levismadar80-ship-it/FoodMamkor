from collections.abc import Callable, MutableMapping
from typing import Any
from uuid import UUID
import logging
import os
import sys

import structlog
from fastapi import Request
from fastapi.responses import Response

from app.utils.pii import redact_url_tokens

_SENSITIVE_KEYS = frozenset(
    {
        "password",
        "token",
        "secret",
        "authorization",
        "access_token",
        "refresh_token",
        "api_key",
    }
)


def _redact_sensitive(
    logger: Any, method: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    for key in list(event_dict.keys()):
        if key.lower() in _SENSITIVE_KEYS:
            event_dict[key] = "[REDACTED]"
    return event_dict


def _add_correlation_id(
    logger: Any, method: str, event_dict: MutableMapping[str, Any]
) -> MutableMapping[str, Any]:
    try:
        from asgi_correlation_id import correlation_id

        rid = correlation_id.get()
        if rid:
            event_dict["request_id"] = rid
    except Exception:
        pass
    return event_dict


def configure_logging() -> None:
    log_level_name = os.getenv("LOG_LEVEL", "INFO").upper()
    log_level = getattr(logging, log_level_name, logging.INFO)
    # MEH-483: default to JSON in non-dev so Railway/Sentry log searches
    # can grep on `request_id`. `LOG_FORMAT` env var still wins when set.
    # `ENV` is the canonical env var (config.py:37,113,127).
    _is_dev = os.getenv("ENV", "development").lower() == "development"
    log_format = os.getenv("LOG_FORMAT", "console" if _is_dev else "json").lower()

    shared_processors: list[Any] = [
        structlog.contextvars.merge_contextvars,
        _add_correlation_id,
        # NOTE: `structlog.stdlib.add_logger_name` intentionally OMITTED.
        # That processor reads `logger.name`, but the `PrintLogger`
        # instances produced by `PrintLoggerFactory` below have no `.name`
        # attribute. The combination crashed every `log.info(...)` call on
        # production-shape startup (MEH-260, AttributeError at
        # structlog/stdlib.py:805 "'PrintLogger' object has no attribute
        # 'name'") — never observed earlier only because staging was
        # drift-stuck on pre-MEH-240 code. If the logger name is needed
        # in output, either bind it manually (`log.bind(logger=name)`)
        # or switch `logger_factory` to `structlog.stdlib.LoggerFactory()`
        # — that path produces stdlib loggers which expose `.name` but
        # routes output through the logging module instead of direct
        # stdout writes, which Railway's log panel handles differently.
        structlog.stdlib.add_log_level,
        structlog.stdlib.PositionalArgumentsFormatter(),
        structlog.processors.TimeStamper(fmt="iso"),
        structlog.processors.StackInfoRenderer(),
        _redact_sensitive,
    ]

    renderer: Any
    if log_format == "json":
        renderer = structlog.processors.JSONRenderer()
    else:
        renderer = structlog.dev.ConsoleRenderer()

    structlog.configure(
        processors=shared_processors
        + [
            structlog.processors.format_exc_info,
            renderer,
        ],
        wrapper_class=structlog.make_filtering_bound_logger(log_level),
        context_class=dict,
        logger_factory=structlog.PrintLoggerFactory(sys.stdout),
        cache_logger_on_first_use=True,
    )

    # Keep stdlib logging at the same level so existing logging.getLogger calls work.
    logging.basicConfig(
        level=log_level,
        stream=sys.stdout,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        force=True,
    )
    # MEH-4861: some links carry a token in the address; the access log keeps
    # the line without it.
    install_access_log_filter()


# --- Security events (MEH-4861) ---
#
# Purpose:  The log lines that say who signed in and what was refused, so an
#           attack or a wrong permission can be found afterwards (ASVS 5.0
#           16.3.1, 16.3.2, 16.3.3), and a filter that keeps the tokens some
#           links carry out of uvicorn's access log (16.2.5).
# Does:     `refused` on every 403 and 429 and on a failed sign-in (401);
#           `session_opened` when a session opens. JSON in production, one line each:
#           `event`, `status`, `method`, `route`, `user_id`, `request_id`.
# Does NOT: log an email, a name, a phone, an IP or the address as sent. The
#           route is its template (`/orders/{order_id}`), never the filled one.
#           An ordinary 401 (an expired token, a page opened signed out) is not
#           a refusal worth a line: every visit makes some.
# Related:  app/middleware.py::record_request_metrics (the caller of
#           `log_refusal`) · app/routers/auth.py::issue_session (of
#           `log_session_opened`) · `configure_logging` (installs the filter) ·
#           app/utils/pii.py::redact_url_tokens (the one list of token links) ·
#           docs/LOGGING.md «Security events».
# History:  MEH-4861 (creation, 26/12/2026).

_security = structlog.get_logger("mehamakor.security")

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


def route_template(request: Request) -> str:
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
    _security.warning(
        "refused",
        status=status,
        method=request.method,
        route=route_template(request),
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
    _security.info("session_opened", user_id=str(user_id), role=str(role))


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
