# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3457 PR)
"""
Module:   import_consent
Purpose:  The record of the signup opener's ownership box (MEH-3457, Sapir
          21/12/2026): when the new owner confirmed that the business and the
          content she imported are hers, and the link she imported from.
Touches:  producers.import_consented_at / import_source_url (via the caller's
          Producer(...) constructor).
Does NOT: read the site or the menu (routers/signup_import.py does), or
          commit. A signup without an import writes nothing here.
Related:  backend/app/routers/auth_register_producer.py (both Producer
          creation branches) · frontend/lib/signup-import.js (where the tick
          time waits until signup is sent).
History:  MEH-3457 (creation, 21/12/2026).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

# The tick happens in the browser before the account exists, and the rows
# wait there up to 14 days (frontend/lib/signup-import.js KEEP_MS). A time
# outside that window, or ahead of the server's clock, is not believable, so
# the server's own time is kept instead.
_OLDEST = timedelta(days=15)
_CLOCK_SKEW = timedelta(minutes=5)


def import_consent_columns(
    consented_at: datetime | None, source_url: str | None, now: datetime
) -> dict[str, Any]:
    """The two columns for Producer(...), or {} when she imported nothing."""
    if consented_at is None:
        return {}
    at = (
        consented_at
        if consented_at.tzinfo
        else consented_at.replace(tzinfo=timezone.utc)
    )
    if at > now + _CLOCK_SKEW or at < now - _OLDEST:
        at = now
    return {"import_consented_at": at, "import_source_url": source_url or None}
