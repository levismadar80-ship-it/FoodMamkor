from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.api_errors import api_error_detail
from app.auth import get_current_user
from app.database import get_db
from app.models import Favorite, FavoriteAlert, Producer, User
from app.rate_limit import limiter
from app.schemas.schemas import FavoriteOut
from app.services.cert_badges import attach_page_badges
from app.services.producer_listing import is_business
from app.services.product_order_menu import attach_takes_site_orders_list
from app.services.producer_queries import (
    attach_badge_fields,
    attach_favorites_counts,
)

router = APIRouter(prefix="/users/me/favorites", tags=["favorites"])


@router.get("", response_model=list[FavoriteOut])
def get_favorites(
    user: User = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[FavoriteOut] | list[Favorite]:
    # MEH-248 — inner-join against producers so any orphaned favorite
    # (producer row gone but FK cascade didn't fire on a pre-ondelete
    # migration, or a historical hard-delete that bypassed the cascade)
    # is silently dropped from the response instead of 500'ing when
    # FavoriteOut tries to serialize a null producer.
    favorites = (
        db.query(Favorite)
        .join(Producer, Favorite.producer_id == Producer.id)
        .options(
            joinedload(Favorite.producer).joinedload(Producer.categories),
            # MEH-1660: products + delivery_areas must be eager-loaded so the
            # enrichment loop below stays N+1-free (mirrors the list query in
            # producer_listing.py:126-127). MEH-2060: locations joins the same
            # reasoning — attach_badge_fields now reads it for every producer
            # to derive pickup_points/offers_pickup, so it was already an N+1
            # here (silently, since MEH-2046 added that read without this line).
            joinedload(Favorite.producer).selectinload(Producer.products),
            joinedload(Favorite.producer).selectinload(Producer.delivery_areas),
            joinedload(Favorite.producer).selectinload(Producer.locations),
        )
        # MEH-2465: an organizer is never a business card (ADR-036) — a
        # favorite written before the add-gate below existed stays in the
        # table but is not served.
        # MEH-2513: same for a business that left `approved` after it was
        # saved (suspended / rejected): the row stays, so a reinstated
        # business comes back to the list on its own.
        .filter(Favorite.user_id == user.id, is_business())
        .all()
    )
    # MEH-1660: ProducerListOut serialises computed badge fields
    # (days_since_created, has_producer_license, has_*_products,
    # delivery_count, favorites_count). Without this enrichment the nested
    # producer payload silently drops every badge on /favorites cards.
    # REUSES: backend/app/services/producer_listing.py:476-479
    producers = [f.producer for f in favorites]
    for producer in producers:
        attach_badge_fields(producer)
    attach_favorites_counts(producers, db)
    attach_page_badges(producers, db)  # MEH-2716 · MEH-4159
    # MEH-4222: the card's green «הזמנה במהמקור» line reads this; without it
    # the same business shows the line on home and not on /favorites.
    attach_takes_site_orders_list(producers, db)
    return favorites


@router.post("/{producer_id}", status_code=201, response_model=None)
@limiter.limit("60/minute")  # MEH-3022
def add_favorite(
    request: Request,  # required by slowapi (MEH-3022)
    producer_id: UUID,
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
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("business_not_found", "בית עסק לא נמצא"),
        )

    existing = (
        db.query(Favorite)
        .filter(Favorite.user_id == user.id, Favorite.producer_id == producer_id)
        .first()
    )
    if existing:
        return {"detail": "Already in favorites"}

    try:
        db.add(Favorite(user_id=user.id, producer_id=producer_id))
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
    db.delete(fav)
    # MEH-3222 (B6): alerts require a favorite (alerts.py set_alert_prefs
    # refuses without one). Unfavoriting used to leave the FavoriteAlert row,
    # so WhatsApp/push alerts kept firing for a business she had removed.
    # Re-favoriting starts with alerts off, as for a first favorite.
    db.query(FavoriteAlert).filter(
        FavoriteAlert.user_id == user.id,
        FavoriteAlert.producer_id == producer_id,
    ).delete(synchronize_session=False)
    db.commit()
    return {"detail": "Removed from favorites"}
