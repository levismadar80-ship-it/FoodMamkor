"""MEH-54: Favorite alert preferences + push notification triggers.

Endpoints (all require auth):
  GET  /users/me/favorites/{producer_id}/alerts  — get current prefs
  PUT  /users/me/favorites/{producer_id}/alerts  — upsert prefs + optional push sub

Exported helper:
  fire_alerts(db, producer_id, alert_type, content, target_cities=None)
    alert_type: "new_event" | "new_product" | "delivery_area" | "new_recipe"
    content: AlertContent(title, body, url)
    target_cities: optional list[str] — when provided (delivery_area), only
      users whose User.city normalizes to one of them receive the alert
      (MEH-1360); "{cities}" in content.body is replaced per-recipient with
      their matched cities only.
    Called from events.py + producer_me.py via FastAPI BackgroundTasks.
"""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.rate_limit import limiter
from app.auth import get_current_user
from app.database import get_db
from app.models import Favorite, FavoriteAlert, User

from app.schemas.schemas import AlertPrefsIn, AlertPrefsOut


router = APIRouter(prefix="/users/me/favorites", tags=["alerts"])


# ============================================================
# Endpoints
# ============================================================


@router.get("/{producer_id}/alerts", response_model=AlertPrefsOut)
def get_alert_prefs(
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AlertPrefsOut:
    alert = (
        db.query(FavoriteAlert)
        .filter(
            FavoriteAlert.user_id == user.id,
            FavoriteAlert.producer_id == producer_id,
        )
        .first()
    )
    if not alert:
        return AlertPrefsOut(
            enabled=False,
            notify_new_product=False,
            notify_new_event=False,
            notify_delivery_area=False,
            notify_new_recipe=False,
            notify_new_group_buy=False,
            notify_new_rescue=False,
            notify_new_post=False,
            whatsapp_opt_in=False,
            has_push=False,
        )
    return AlertPrefsOut(
        enabled=True,
        notify_new_product=bool(alert.notify_new_product),
        notify_new_event=bool(alert.notify_new_event),
        notify_delivery_area=bool(alert.notify_delivery_area),
        notify_new_recipe=bool(alert.notify_new_recipe),
        notify_new_group_buy=_pref_on(alert.notify_new_group_buy),  # type: ignore[arg-type]
        notify_new_rescue=_pref_on(alert.notify_new_rescue),  # type: ignore[arg-type]
        notify_new_post=bool(alert.notify_new_post),
        whatsapp_opt_in=bool(alert.whatsapp_opt_in),
        has_push=bool(alert.push_subscription),
    )


@router.put("/{producer_id}/alerts", response_model=AlertPrefsOut)
@limiter.limit("60/minute")  # MEH-3022
def upsert_alert_prefs(
    request: Request,  # required by slowapi (MEH-3022)
    producer_id: UUID,
    data: AlertPrefsIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AlertPrefsOut:
    fav = (
        db.query(Favorite)
        .filter(
            Favorite.user_id == user.id,
            Favorite.producer_id == producer_id,
        )
        .first()
    )
    if not fav:
        raise HTTPException(
            status_code=400, detail="יש לשמור את בית העסק במועדפים תחילה"
        )

    # MEH-1191: defense-in-depth. Refuse to persist whatsapp_opt_in=true when the
    # user has no phone on file — otherwise fire_alerts (:194) skips the WhatsApp
    # branch silently and the toggle promises a delivery it can never make. The
    # :194 guard STAYS (correct last-line defense); this is the first line.
    if data.whatsapp_opt_in and not (user.phone and user.phone.strip()):
        raise HTTPException(
            status_code=422,
            detail="יש להזין מספר טלפון כדי להפעיל עדכונים בוואטסאפ",
        )

    alert = (
        db.query(FavoriteAlert)
        .filter(
            FavoriteAlert.user_id == user.id,
            FavoriteAlert.producer_id == producer_id,
        )
        .first()
    )

    if alert:
        alert.notify_new_product = data.notify_new_product  # type: ignore[assignment]
        alert.notify_new_event = data.notify_new_event  # type: ignore[assignment]
        alert.notify_delivery_area = data.notify_delivery_area  # type: ignore[assignment]
        alert.notify_new_recipe = data.notify_new_recipe  # type: ignore[assignment]
        alert.notify_new_group_buy = data.notify_new_group_buy  # type: ignore[assignment]
        alert.notify_new_rescue = data.notify_new_rescue  # type: ignore[assignment]
        alert.notify_new_post = data.notify_new_post  # type: ignore[assignment]
        alert.whatsapp_opt_in = data.whatsapp_opt_in  # type: ignore[assignment]
        if data.push_subscription is not None:
            alert.push_subscription = data.push_subscription  # type: ignore[assignment]
    else:
        alert = FavoriteAlert(
            user_id=user.id,
            producer_id=producer_id,
            notify_new_product=data.notify_new_product,
            notify_new_event=data.notify_new_event,
            notify_delivery_area=data.notify_delivery_area,
            notify_new_recipe=data.notify_new_recipe,
            notify_new_group_buy=data.notify_new_group_buy,
            notify_new_rescue=data.notify_new_rescue,
            notify_new_post=data.notify_new_post,
            whatsapp_opt_in=data.whatsapp_opt_in,
            push_subscription=data.push_subscription,
        )
        db.add(alert)

    db.commit()
    db.refresh(alert)
    return AlertPrefsOut(
        enabled=True,
        notify_new_product=bool(alert.notify_new_product),
        notify_new_event=bool(alert.notify_new_event),
        notify_delivery_area=bool(alert.notify_delivery_area),
        notify_new_recipe=bool(alert.notify_new_recipe),
        notify_new_group_buy=_pref_on(alert.notify_new_group_buy),  # type: ignore[arg-type]
        notify_new_rescue=_pref_on(alert.notify_new_rescue),  # type: ignore[arg-type]
        notify_new_post=bool(alert.notify_new_post),
        whatsapp_opt_in=bool(alert.whatsapp_opt_in),
        has_push=bool(alert.push_subscription),
    )


# ============================================================
# Alert firing helper (called via BackgroundTasks from other routers)
# ============================================================


def _pref_on(value: bool | None) -> bool:
    """A NULL-is-ON preference read: only an explicit False is off."""
    return value is not False
