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
from datetime import datetime, timezone

from fastapi import HTTPException

_BAD_CURSOR = "הסמן לדף הבא לא תקין. התחילו מהדף הראשון, בלי cursor."


def encode(offset: int, as_of: datetime) -> str:
    raw = json.dumps({"o": offset, "t": int(as_of.timestamp())}, separators=(",", ":"))
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode(cursor: str) -> tuple[int, datetime]:
    """(offset, as_of) of a cursor, or a Hebrew 422."""
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded.encode()))
        offset, stamp = data["o"], data["t"]
        if not isinstance(offset, int) or not isinstance(stamp, int) or offset < 0:
            raise ValueError
        return offset, datetime.fromtimestamp(stamp, tz=timezone.utc)
    except (binascii.Error, ValueError, KeyError, TypeError, OverflowError, OSError):
        raise HTTPException(status_code=422, detail=_BAD_CURSOR) from None
