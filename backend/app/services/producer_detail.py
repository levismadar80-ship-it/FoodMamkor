"""
Module:   producer_detail
Purpose:  Load one public business page (by slug or by id) and build the
          ProducerDetailOut it answers with.
Touches:  producers + its collections (read) · reports (count) ·
          retired_slugs (410 / moved) · kashrut_badge_requests (read).
Does NOT: register routes or rate limits — GET /producers/by-slug/{slug} and
          GET /producers/{id} stay in routers/producers.py. Does not record a
          view — POST /producers/{id}/view does (MEH-2159).
Related:  backend/app/routers/producers.py (the two GET handlers) ·
          backend/app/services/kashrut_cert_proxy.py (servable_kashrut_certs) ·
          backend/app/services/producer_queries.py (attach_* helpers).
History:  MEH-3559 (moved here verbatim from routers/producers.py, no
          behaviour change); earlier history is in the inline anchors.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Query, Session, selectinload

from app.services.producer_queries import business_not_found
from app.delivery_promises import hold_terms
from app.models import Producer, User
from app.schemas.schemas import KashrutCertRef, ProducerDetailOut
from app.services import retired_slugs  # MEH-2534
from app.services.access_request import can_request_ownership  # MEH-4590
from app.services.cert_badges import attach_page_badges
from app.services.kashrut_cert_proxy import servable_kashrut_certs
from app.services.kashrut_claim_words import hide_kashrut_claims, kashrut_gated
from app.services.producer_faqs import faqs_of  # MEH-3506
from app.services.producer_posts import public_posts  # MEH-4569
from app.services.producer_listing import is_business, is_business_row
from app.services import order_places  # MEH-4198
from app.services.next_handover import attach_upcoming  # MEH-4166
from app.utils.clock import israel_now
from app.services.product_order_menu import attach_home_pickup, attach_takes_site_orders
from app.services.product_lead_days import attach_site_order_days
from app.services.product_search import mark_sold_out
from app.services.product_order_custom import custom_request_lead_days  # MEH-4390
from app.services.popular_products import popular_product_ids  # MEH-4572
from app.services.producer_queries import (
    attach_badge_fields,
    attach_favorites_count,
)


def _detail_query(db: Session) -> Query[Producer]:
    return db.query(Producer).options(
        # MEH-3385: one SELECT per collection. Three collection
        # joinedloads multiplied categories × products × delivery areas
        # into one result set. Order comes from each relationship's
        # order_by (models.py: categories by position, products by position).
        selectinload(Producer.categories),
        selectinload(Producer.products),
        selectinload(Producer.delivery_areas),
        # MEH-1402 — locations[] for ProducerDetailOut (separate SELECT).
        selectinload(Producer.locations),
        # MEH-1823: active_offer reads this collection — eager-load it here
        # or the property fires one query per producer on every list page.
        selectinload(Producer.offers),
    )


def producer_by_slug_or_raise(db: Session, slug: str) -> Producer:
    """The public business at `slug`; 410 for a deleted one, 404 otherwise."""
    producer = (
        _detail_query(db)
        # A hidden test business is 404 here too: this read carries no account,
        # and its page shows the owner's phone (refs MEH-4467, Sapir's card
        # 26/12/2026). An admin opens it by id, producer_by_id_for_viewer.
        .filter(Producer.slug == slug, is_business())
        .first()
    )
    if not producer:
        # MEH-2534: the URL of a deleted business answers 410, so the page can
        # say it is no longer listed instead of "not found". The page itself
        # streams 200 + noindex (like the MEH-1045 404 path); 410 is the API's
        # status, not the HTML's. Everything else that misses stays 404.
        if retired_slugs.is_gone(db, slug):
            raise HTTPException(status_code=410, detail="בית העסק כבר לא במהמקור")
        # MEH-3336: a renamed business. Still a 404 to every client that only
        # asks "is it here" — the page edge (middleware.js) reads `slug` and
        # answers the browser with a 301 to the current URL.
        new_slug = retired_slugs.moved_to(db, slug)
        if new_slug:
            raise HTTPException(
                status_code=404,
                detail={
                    "code": "slug_moved",
                    "message": "בית העסק עבר לכתובת חדשה",
                    "slug": new_slug,
                },
            )
        raise business_not_found()
    return producer


def producer_by_id_for_viewer(
    db: Session, producer_id: UUID, viewer: User | None
) -> Producer:
    """The business with `producer_id`, or 404 — also 404 for a non-public
    row unless the viewer is its owner or an admin."""
    query = _detail_query(db).filter(Producer.id == producer_id)
    if viewer is None:
        # Anonymous readers cannot see non-public rows. Filter them before
        # selectinload hydrates the five detail collections; the authenticated
        # owner/admin carve-out below keeps its existing behavior.
        query = query.filter(is_business())
    producer = query.first()
    if not producer:
        raise business_not_found()

    # MEH-254 — pending/rejected producers are not consented-to-public. Only
    # the owner and admins may fetch them by UUID; everyone else sees 404 so
    # the UUID can't be used to enumerate queue state.
    # MEH-2459 — an organizer is never a public business either: same
    # owner/admin carve-out, same 404 for everyone else (its public face is
    # /organizers/{slug}, chunk 3).
    # MEH-2952: and a seeded test row (is_test) — same carve-out; it has no
    # public face at all.
    if not is_business_row(producer):
        is_admin = getattr(viewer, "role", None) == "admin"
        is_owner = viewer is not None and viewer.producer_id == producer.id
        if not (is_admin or is_owner):
            raise business_not_found()
    return producer


def _delivery_days_from_order_hours(
    db: Session, result: Any, producer: Producer
) -> None:
    """MEH-4821: a city with no day of its own is delivered to on every day of
    the shared delivery hours, and the order form offers those days
    (order_delivery_days.fits), so the page names them instead of «בתיאום
    מראש». A zone with hours of its own already has its days."""
    hours = order_places.delivery_hour_days(db, producer.id)
    for area in result.delivery_areas:
        days = [] if area.delivery_days else hours.days_for(area)
        if days:
            area.delivery_days = days
            area.delivery_day = days[0]  # the page's rows read both


def _days_from_order_hours(db: Session, result: Any, producer: Producer) -> None:
    """MEH-4198: a pickup point shows the days of its order hours, so the
    page and the order form name the same days. The public row carries no
    id (ProducerLocationOut), so it is matched to the ORM row it was read
    from, in the same order; a point with no hours keeps its written days."""
    _delivery_days_from_order_hours(db, result, producer)
    days = order_places.point_days(db, producer.id)
    if not days or len(producer.locations) != len(result.locations):
        return
    for row, loc in zip(producer.locations, result.locations, strict=True):
        if loc.kind in order_places.ORDER_POINT_KINDS and row.id in days:
            loc.pickup_days = days[row.id]


def detail_payload(
    db: Session, producer: Producer, viewer: User | None = None
) -> ProducerDetailOut:
    """ProducerDetailOut for a loaded producer — the same for both GETs.
    `viewer` (the by-id GET) only opens ordering on a hidden test business
    for an admin (product_order_menu.takes_orders)."""
    # MEH-18 — compute badge fields from the already-loaded relationships.
    attach_badge_fields(producer)
    # MEH-106: social proof count.
    attach_favorites_count(producer, db)
    attach_page_badges([producer], db)  # MEH-2716 · MEH-4159

    result = ProducerDetailOut.model_validate(producer)
    attach_takes_site_orders(db, result, producer, viewer)  # MEH-3216 stage 5b
    if result.offers_delivery:
        hold_terms(result)  # MEH-4821: now that the site's minimum is known
    attach_home_pickup(db, [result])  # MEH-4786
    result.custom_request_lead_days = custom_request_lead_days(  # MEH-4390
        db, producer, viewer
    )
    if result.takes_site_orders:  # MEH-4198: one schedule per pickup point
        _days_from_order_hours(db, result, producer)
        attach_site_order_days(db, result, producer.id)  # MEH-4821
        mark_sold_out(result.products, producer.products)  # MEH-4821
        result.popular_product_ids = popular_product_ids(db, producer.id)
    attach_upcoming(result, producer, israel_now())  # MEH-4166
    # MEH-1672: badge codes only — the proxy owns the bytes and the URL.
    result.kashrut_certs = [
        KashrutCertRef(badge_code=c.badge_code)
        for c in servable_kashrut_certs(db, producer)
    ]
    result.posts = public_posts(db, producer.id)  # MEH-4569
    result.faqs = faqs_of(db, producer.id)  # MEH-3506
    result.can_request_ownership = can_request_ownership(  # MEH-4590
        db, producer, viewer
    )
    if kashrut_gated(producer):  # MEH-2572: both were set after the schema's gate
        hide_kashrut_claims(result)
    return result
