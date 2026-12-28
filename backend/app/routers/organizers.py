"""
Module:   organizers
Purpose:  The public face of a markets / events organizer (kind='organizer',
          ADR-036): its page (/organizers/{slug}) and the slug list the
          sitemap reads. An organizer is never a business, so nothing here
          goes through the business routes or is_business().
Touches:  producers (read), events (read).
Does NOT: list organizers as businesses (producer_listing.is_business() keeps
          them out of every business surface), write anything, or expose
          the street address (owner/admin only, MEH-829 precedent).
Related:  backend/app/routers/events.py (_serialize — the EventOut shape the
          page's event list reuses), backend/app/routers/producers.py
          (by-slug — the business twin this deliberately does not share).
History:  MEH-2461 (creation); MEH-2475 (profile + contact fields).
"""

from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import joinedload, Query, Session

from app.database import get_db
from app.models import Event, Producer
from app.rate_limit import limiter, public_read_key
from app.services.event_views import _serialize as serialize_event
from app.services.kashrut_claim_words import public_text  # MEH-2572
from app.services.producer_listing import not_test_producer  # MEH-2952
from app.services.registrations import registered_counts
from app.schemas.schemas import OrganizerPublicOut, OrganizerSlugOut
from app.utils.clock import israel_today

router = APIRouter(tags=["organizers"])

# REUSES: backend/app/routers/producers.py:91 — same edge policy as the public
# catalog: an approved organizer page is public, static-ish content.
_PUBLIC_CACHE = "public, s-maxage=30, stale-while-revalidate=30"


def _public_organizer_query(db: Session) -> Query[Producer]:
    """The one rule for "this organizer is public": approved AND
    kind='organizer'. The mirror image of is_business(), test rows excluded
    the same way (MEH-2952)."""
    return db.query(Producer).filter(
        Producer.status == "approved",
        Producer.kind == "organizer",
        not_test_producer(),
    )


@router.get("/organizers", response_model=list[OrganizerSlugOut])
@limiter.limit("120/minute", key_func=public_read_key)
def list_organizer_slugs(
    request: Request, response: Response, db: Session = Depends(get_db)
) -> list[OrganizerSlugOut]:
    """Slugs of every public organizer — the sitemap's source for
    /organizers/{slug} (MEH-2461: organizer pages are public, so they are
    listed; never under /producers)."""
    response.headers["Cache-Control"] = _PUBLIC_CACHE
    rows = (
        _public_organizer_query(db)
        .filter(Producer.slug.isnot(None))
        .order_by(Producer.name)
        .all()
    )
    return [OrganizerSlugOut(slug=p.slug, name=p.name) for p in rows]


@router.get("/organizers/{slug}", response_model=OrganizerPublicOut)
@limiter.limit("120/minute", key_func=public_read_key)
def get_organizer(
    slug: str, request: Request, response: Response, db: Session = Depends(get_db)
) -> Any:
    """An approved organizer's page: profile + its upcoming events.

    404 for a business slug, a pending organizer and an unknown slug alike —
    the business has its own page, and a pending row is not consented-to-public
    (MEH-254). Upcoming = active and dated today-or-later in Israel, soonest
    first; past events are not listed."""
    organizer = _public_organizer_query(db).filter(Producer.slug == slug).first()
    if organizer is None:
        raise HTTPException(status_code=404, detail="מארגן לא נמצא")
    events = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(
            Event.producer_id == organizer.id,
            Event.is_active.is_(True),
            Event.event_date >= israel_today(),
        )
        .order_by(Event.event_date.asc(), Event.event_time.asc())
        .all()
    )
    counts = registered_counts(db, event_ids=[ev.id for ev in events])  # type: ignore[misc]
    response.headers["Cache-Control"] = _PUBLIC_CACHE
    return OrganizerPublicOut(
        id=organizer.id,
        name=organizer.name,
        slug=organizer.slug,
        # MEH-2572: no typed «כשר» without a current certificate.
        description=public_text(organizer, organizer.description),  # type: ignore[arg-type]
        short_description=public_text(organizer, organizer.short_description),  # type: ignore[arg-type]
        city=organizer.city,
        images=organizer.images or [],
        phone=organizer.phone,
        instagram=organizer.instagram,
        website=organizer.website,
        facebook=organizer.facebook,
        tiktok=organizer.tiktok,
        # MEH-2475: the profile + contact fields the dashboard collects.
        owner_bio=public_text(organizer, organizer.owner_bio),  # type: ignore[arg-type]
        owner_photo_url=organizer.owner_photo_url,
        contact_name=organizer.contact_name,
        established_year=organizer.established_year,
        primary_contact_method=organizer.primary_contact_method,
        contact_email=organizer.contact_email,
        whatsapp_group=organizer.whatsapp_group,
        external_order_form=organizer.external_order_form,
        upcoming_events=[serialize_event(ev, counts.get(ev.id, 0)) for ev in events],  # type: ignore[call-overload]
    )
