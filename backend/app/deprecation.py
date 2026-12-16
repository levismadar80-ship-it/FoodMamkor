"""
Module:   deprecation
Purpose:  One helper that marks a public route as on its way out (MEH-4552):
          `Deprecation` (RFC 9745) and `Sunset` (RFC 8594) headers, plus a
          `Link` to what replaces it, on every successful answer built from the
          route's return value (not on a returned Response or an error).
Touches:  response headers only.
Does NOT: remove the route or change its body. The route still answers in
          full until its sunset date; removing it is a later PR.
Related:  docs/API_VERSIONING.md (the policy: what may change, how much
          notice) · app/middleware.py (`API-Version`, PR #6269, MEH-2109).
History:  MEH-4552 (creation, 10/12/2026).

Usage — on the route, so OpenAPI shows it too:

    @router.get(
        "/old",
        deprecated=True,
        dependencies=[Depends(deprecated_route(
            since=date(2027, 1, 1), sunset=date(2027, 4, 1), successor="/new"))],
    )
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from email.utils import format_datetime

from fastapi import Response

# docs/API_VERSIONING.md: a breaking change gets at least this much notice.
MIN_NOTICE = timedelta(days=90)


def _midnight_utc(day: date) -> datetime:
    return datetime(day.year, day.month, day.day, tzinfo=UTC)


def deprecated_route(
    *, since: date, sunset: date, successor: str | None = None
) -> Callable[[Response], None]:
    """A FastAPI dependency that adds the deprecation headers to the answer.

    Raises at import time when the notice is shorter than the policy allows,
    so a too-short sunset never reaches a deploy.
    """
    if sunset - since < MIN_NOTICE:
        raise ValueError(
            f"sunset {sunset} is less than {MIN_NOTICE.days} days after {since}"
        )
    # RFC 9745 §2.1: a Structured Field Date, "@" + Unix seconds.
    deprecation = f"@{int(_midnight_utc(since).timestamp())}"
    # RFC 8594 §3: an HTTP-date.
    sunset_value = format_datetime(_midnight_utc(sunset), usegmt=True)

    def add_headers(response: Response) -> None:
        response.headers["Deprecation"] = deprecation
        response.headers["Sunset"] = sunset_value
        if successor:
            response.headers["Link"] = f'<{successor}>; rel="successor-version"'

    return add_headers
