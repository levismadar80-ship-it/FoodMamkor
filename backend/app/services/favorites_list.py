# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   favorites_list
Purpose:  The one query behind a user's saved businesses, with everything a
          business card shows: their own /favorites, and the page their share
          link opens (MEH-4783).
Touches:  DB reads only.
Does NOT: decide who may read the list; each router does.
Related:  routers/favorites.py, routers/favorites_share.py
History:  MEH-4783 (moved out of routers/favorites.py, unchanged)
"""

from typing import Any

from sqlalchemy.orm import Session, joinedload

from app.models import Favorite, Producer
from app.services.cert_badges import attach_page_badges
from app.services.producer_listing import is_business
from app.services.producer_queries import (
    attach_badge_fields,
    attach_favorites_counts,
)
from app.services.product_order_menu import attach_takes_site_orders_list


def favorites_with_cards(
    db: Session, user_id: Any, *, newest_first: bool = False
) -> list[Favorite]:
    # MEH-248 — inner-join against producers so any orphaned favorite
    # (producer row gone but FK cascade didn't fire on a pre-ondelete
    # migration, or a historical hard-delete that bypassed the cascade)
    # is silently dropped from the response instead of 500'ing when
    # FavoriteOut tries to serialize a null producer.
    query = (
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
            # active_offer reads this collection, as on the list pages
            # (producer_listing.py); without it one SELECT per saved business
            # (Sentry MEHAMAKOR-BACKEND-39, MEH-4467).
            joinedload(Favorite.producer).selectinload(Producer.offers),
        )
        # MEH-2465: an organizer is never a business card (ADR-036) — a
        # favorite written before the add-gate below existed stays in the
        # table but is not served.
        # MEH-2513: same for a business that left `approved` after it was
        # saved (suspended / rejected): the row stays, so a reinstated
        # business comes back to the list on its own.
        .filter(Favorite.user_id == user_id, is_business())
    )
    if newest_first:
        query = query.order_by(Favorite.created_at.desc(), Favorite.producer_id)
    favorites = query.all()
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
