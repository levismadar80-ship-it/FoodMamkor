from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.services.producer_queries import business_not_found
from app.auth import get_current_user
from app.database import get_db
from app.models import Favorite, FavoriteAlert, Producer, User
from app.rate_limit import limiter
from app.schemas.schemas import FavoriteOut, FavoriteUndoIn
from app.services import favorite_undo
from app.services.favorites_list import favorites_with_cards
from app.services.producer_listing import is_business

router = APIRouter(prefix="/users/me/favorites", tags=["favorites"])


@router.get("", response_model=list[FavoriteOut])
def get_favorites(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[FavoriteOut] | list[Favorite]:
    return favorites_with_cards(db, user.id)


@router.post("/{producer_id}", status_code=201, response_model=None)
@limiter.limit("60/minute")  # MEH-3022
def add_favorite(
    request: Request,  # required by slowapi (MEH-3022)
    producer_id: UUID,
    undo: FavoriteUndoIn | None = None,  # MEH-3135: «ביטול» after a removal
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-2465: an organizer cannot be saved as a business (ADR-036).
    # MEH-2513: nor can a business that is not live (suspended, rejected,
    # draft, pending) — same 404 as a missing one.
    producer = (
        db.query(Producer).filter(Producer.id == producer_id, is_business()).first()
    )
    if not producer:
        raise business_not_found()

    existing = (
        db.query(Favorite)
        .filter(Favorite.user_id == user.id, Favorite.producer_id == producer_id)
        .first()
    )
    if existing:
        return {"detail": "Already in favorites"}

    try:
        db.add(
            Favorite(
                user_id=user.id,
                producer_id=producer_id,
                created_at=favorite_undo.saved_moment(undo.saved_at if undo else None),
            )
        )
        if undo and undo.alerts:
            favorite_undo.restore_alerts(db, user, producer_id, undo.alerts)
        db.commit()
    except IntegrityError:
        # Concurrent request already inserted the same row — idempotent.
        db.rollback()
    return {"detail": "Added to favorites"}


@router.delete("/{producer_id}", response_model=None)
@limiter.limit("60/minute")  # MEH-3022
def remove_favorite(
    request: Request,  # required by slowapi (MEH-3022)
    producer_id: UUID,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    fav = (
        db.query(Favorite)
        .filter(Favorite.user_id == user.id, Favorite.producer_id == producer_id)
        .first()
    )
    if not fav:
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא במועדפים")
    alerts = db.query(FavoriteAlert).filter(
        FavoriteAlert.user_id == user.id,
        FavoriteAlert.producer_id == producer_id,
    )
    undo = {
        "saved_at": fav.created_at,
        "alerts": favorite_undo.alerts_of(alerts.first()),
    }
    db.delete(fav)
    # MEH-3222 (B6): alerts require a favorite (alerts.py set_alert_prefs
    # refuses without one). Unfavoriting used to leave the FavoriteAlert row,
    # so WhatsApp/push alerts kept firing for a business she had removed.
    # Re-favoriting starts with alerts off, as for a first favorite; only
    # «ביטול» brings them back, from `undo` in this answer (MEH-3135).
    alerts.delete(synchronize_session=False)
    db.commit()
    return {"detail": "Removed from favorites", "undo": undo}
