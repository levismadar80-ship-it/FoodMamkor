"""
Module:   favorite_undo
Purpose:  «ביטול» after a heart is emptied (MEH-3135). The removal is done at
          once (Sapir's ruling, 12/08); its answer carries what the save held,
          and the page sends that back with the next save, so the business or
          item returns with its update settings and its place in the list.
Touches:  nothing by itself: the routers own the rows and the commit.
Does NOT: keep anything on the server after a removal, or bring back a save
          that already exists.
Related:  app/routers/favorites.py, app/routers/saved_items.py,
          frontend/lib/favorite-save.js
History:  MEH-3135 (creation).
"""

from datetime import datetime
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import FavoriteAlert, User
from app.models.utc_datetime import as_utc
from app.schemas.schemas import AlertPrefsIn
from app.services.push_endpoint import is_push_service
from app.utils.clock import utc_now

# Every choice the updates panel stores; the push subscription goes separately.
_PREFS = tuple(f for f in AlertPrefsIn.model_fields if f != "push_subscription")


def alerts_of(alert: FavoriteAlert | None) -> dict[str, Any] | None:
    """The stored choices in the shape the save takes back; None = no updates."""
    if alert is None:
        return None
    # An endpoint stored before the push-service check would refuse the undo.
    push = alert.push_subscription
    if not is_push_service((push or {}).get("endpoint")):  # type: ignore[call-overload]
        push = None  # type: ignore[assignment]
    # NULL reads as on, as everywhere else (alerts._pref_on).
    prefs = {name: getattr(alert, name) is not False for name in _PREFS}
    return {**prefs, "push_subscription": push}


def saved_moment(saved_at: datetime | None) -> datetime:
    """When it was first saved; never later than now."""
    now = utc_now()
    if saved_at is None:
        return now
    try:
        return min(as_utc(saved_at), now)
    except OverflowError:  # a made-up year 1: outside what a date can hold in UTC
        return now


def restore_alerts(
    db: Session, user: User, producer_id: UUID, prefs: AlertPrefsIn
) -> None:
    """Add the update settings back beside the favorite, in its transaction."""
    exists = (
        db.query(FavoriteAlert.id)
        .filter(
            FavoriteAlert.user_id == user.id,
            FavoriteAlert.producer_id == producer_id,
        )
        .first()
    )
    if exists:
        return
    values = prefs.model_dump()
    # MEH-1191: no WhatsApp updates without a phone (she may have removed it).
    values["whatsapp_opt_in"] = bool(
        prefs.whatsapp_opt_in and (user.phone or "").strip()
    )
    db.add(FavoriteAlert(user_id=user.id, producer_id=producer_id, **values))
