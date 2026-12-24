"""Opaque cursor for the public business list (MEH-2109, Ora scan 10/12/2026).

Purpose:  Let a reader walk `GET /producers` page by page without seeing a
          business twice when one joins mid-walk. The cursor holds the offset
          of the next page and the moment the first page was read; every page
          after it leaves out businesses created after that moment.
Does NOT: sign the cursor. It is not a secret and grants nothing: a hand-made
          cursor only picks another offset or moment of the same public list.
Related:  backend/app/routers/producers.py (`cursor`, `X-Next-Cursor`, `Link`)
          · backend/app/services/producer_listing.py (`created_before`).
History:  MEH-2109 (10/12/2026).
"""

from __future__ import annotations

import base64
import binascii
import json
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from app.api_errors import api_error_detail

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)
# Far past any real walk (100 rows a page), and inside Postgres' bigint: a
# hand-made offset of 10**30 was a 500 before this cap (reviewer probe).
OFFSET_MAX = 100_000


def _micros(moment: datetime) -> int:
    """Microseconds since the epoch. Whole seconds would drop a business
    created in the same second just before page 1: listed on page 1, left out
    of the next pages, so the offset would skip a row."""
    return (moment - _EPOCH) // timedelta(microseconds=1)


def encode(offset: int, as_of: datetime) -> str:
    raw = json.dumps({"o": offset, "t": _micros(as_of)}, separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode(cursor: str) -> tuple[int, datetime]:
    """(offset, as_of) of a cursor, or a Hebrew 422."""
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode()))
        offset, stamp = data["o"], data["t"]
        # `type(...) is int`: a JSON true is an int to isinstance.
        if type(offset) is not int or type(stamp) is not int:
            raise ValueError
        if not 0 <= offset <= OFFSET_MAX:
            raise ValueError
        as_of = _EPOCH + timedelta(microseconds=stamp)
        # A year of 1 or 9999 has no Israel day (producer_queries.py): a 500.
        if not 1970 <= as_of.year < 9999:
            raise ValueError
        return offset, as_of
    except (binascii.Error, ValueError, KeyError, TypeError, OverflowError, OSError):
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "bad_cursor", "הסמן לדף הבא לא תקין. התחילו שוב מהדף הראשון."
            ),
        ) from None
