"""
Module:   db_errors
Purpose:  A value longer than its `varchar(n)` column (Postgres SQLSTATE 22001,
          «value too long for type character varying») answers 422 with a
          sentence a person can act on, instead of a bare 500. The same for
          a number or time Postgres cannot hold, and for a NUL character
          (MEH-4467).
Does NOT: replace the per-field limits. Every input that reaches a String(n)
          column should refuse a long value itself (MEH-4443 capped the 22 that
          did not); this is the net under them, so the next field someone
          forgets fails as "shorten it" and not as "server error". Every other
          database error still goes to the 500 handler.
Related:  middleware.py install_middlewares · api_errors.py ·
          frontend/messages/he.json error.api.text_too_long.
History:  MEH-4443 (15/12/2026, the varchar audit: 312 String(n) columns,
          22 inputs with no limit, nothing mapped DataError).
"""

from __future__ import annotations

import logging
import re

from fastapi.responses import JSONResponse
from sqlalchemy.exc import DataError
from starlette.requests import Request
from starlette.responses import Response

from app.api_errors import api_error_detail
from app.problem_details import as_problem
from app.validation_messages import NUL_IN_TEXT

log = logging.getLogger(__name__)

NUL_MESSAGE = "cannot contain NUL (0x00)"  # psycopg2's own words
STRING_TOO_LONG = "22001"  # SQLSTATE string_data_right_truncation
# A number or a time Postgres cannot hold: numeric_value_out_of_range,
# datetime_field_overflow, invalid_time_zone_displacement_value.
OUT_OF_RANGE = {"22003", "22008", "22009"}
# Postgres names the limit, not the column: «value too long for type
# character varying(100)». The limit is what the person can act on.
_LIMIT_RE = re.compile(r"(?:varying|character)\((\d+)\)")


def _sqlstate(exc: DataError) -> str | None:
    orig = exc.orig
    return getattr(orig, "pgcode", None) or getattr(orig, "sqlstate", None)


def _plain_422(request: Request, detail: str) -> Response:
    return as_problem(
        request, JSONResponse(status_code=422, content={"detail": detail})
    )


async def data_error(request: Request, exc: Exception) -> Response:
    """422 for a too-long string, or a number or time Postgres cannot hold;
    anything else is re-raised to the 500 path."""
    if not isinstance(exc, DataError):
        raise exc
    state = _sqlstate(exc)
    if state in OUT_OF_RANGE:
        # MEH-4467 (fuzz run 25/12/2026): ?page=2**62, a participants cap above
        # the column's integer, a time with the offset +16:00. An error in the
        # log, as below: the value can also be one the server computed.
        log.error("db_value_out_of_range path=%s", request.url.path)
        return _plain_422(
            request, "אחד הערכים מחוץ לטווח המותר. צריך לתקן אותו ולנסות שוב."
        )
    if state != STRING_TOO_LONG:
        raise exc
    # A field without its own limit reached the column: a bug to fix, so it
    # is logged as an error (Sentry picks it up) even though the user gets a
    # clear answer.
    log.error(
        "db_value_too_long path=%s detail=%s",
        request.url.path,
        str(exc.orig).splitlines()[0] if exc.orig else "",
    )
    # «השמירה לא הושלמה», not «nothing was saved»: a route that commits twice
    # may have kept its first commit.
    found = _LIMIT_RE.search(str(exc.orig))
    if found:
        detail = api_error_detail(
            "text_too_long",
            "השמירה לא הושלמה: אחד השדות ארוך מ-{max} תווים. צריך לקצר אותו ולשמור שוב.",
            max=int(found.group(1)),
        )
    else:
        detail = api_error_detail(
            "text_too_long_plain",
            "השמירה לא הושלמה: אחד השדות ארוך מדי. צריך לקצר אותו ולשמור שוב.",
        )
    return as_problem(
        request, JSONResponse(status_code=422, content={"detail": detail})
    )


async def nul_in_value(request: Request, exc: Exception) -> Response:
    """422 for a NUL character in a value sent to Postgres; any other
    ValueError is re-raised to the 500 path.

    Postgres text cannot hold NUL, so psycopg2 refuses the value before it
    sends the query, with a bare ValueError. No person types one; a robot does
    (MEH-4467, found by the fuzz run of 25/12/2026 on GET /cities/center).
    """
    # The exact type: a subclass (pydantic's ValidationError) can quote an input
    # that holds the same words.
    if type(exc) is not ValueError or NUL_MESSAGE not in str(exc):
        raise exc
    log.warning("db_value_has_nul path=%s", request.url.path)
    return _plain_422(request, NUL_IN_TEXT)
