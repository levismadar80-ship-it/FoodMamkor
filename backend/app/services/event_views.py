# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   event_views
Purpose:  What an event looks like in an answer: one shape for the public
          lists, the business's own list, the admin and the AI apps.
Touches:  reads the event, its business and its sign-up counts.
Does NOT: decide who may see an event (routers/events.py does) or change one
          (event_writes.py).
Related:  app/services/event_writes.py, app/routers/events.py
History:  MEH-4467 (moved out of routers/events.py, no behaviour change)
"""

from datetime import date
from typing import cast

from app.models import Event
from app.schemas.schemas import EventOut
from app.services.producer_images import event_fallback_image
from app.services.registrations import registered_counts
from app.utils.clock import utc_now
from sqlalchemy.orm import Session, object_session


def _serialize(event: Event, registered: int | None = None) -> EventOut:
    """`registered` = active on-site sign-ups (MEH-2763). List routes pass it
    from one grouped query; a single-event caller leaves it None and it is
    counted here."""
    if registered is None:
        session = object_session(event)
        registered = (
            registered_counts(session, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
            if session is not None
            else 0
        )
    method = event.registration_method or "site_form"
    # MEH-4800: the off-site number counts only while the site takes the
    # sign-ups; with another method the owner no longer sees or edits it, and
    # it would keep the page on «מלא».
    outside = (event.participants_count or 0) if method == "site_form" else 0
    spots_left = (
        max(0, event.max_participants - registered - outside)
        if event.max_participants is not None
        else None
    )
    return EventOut(
        id=event.id,
        producer_id=event.producer_id,
        producer_name=event.producer.name if event.producer else None,
        # MEH-2459: the event card links to the owner's page by kind.
        owner_kind=event.producer.kind if event.producer else "producer",
        owner_slug=event.producer.slug if event.producer else None,
        # MEH-2768: «איך נרשמים?» = WhatsApp / phone, and «או שאלה למארגנים»,
        # dial the business. The same number its public page already shows.
        producer_phone=event.producer.phone if event.producer else None,
        # MEH-2546: an owner photo the event falls back to when it has no
        # image of its own. One pick per event (event_fallback_image), so
        # the business-page row, the lists and the event page show the same
        # photo. Read-only, no schema change.
        owner_image_url=(
            event_fallback_image(
                event.producer.images, cast("date | None", event.event_date)
            )
            if event.producer
            else None
        ),
        title=event.title,
        description=event.description,
        event_date=event.event_date,
        event_time=event.event_time,
        end_time=event.end_time,
        location=event.location,
        city=event.city,
        lat=event.lat,
        lng=event.lng,
        image_url=event.image_url,
        category=event.category,
        price=int(event.price or 0),
        price_on_request=bool(event.price_on_request),  # MEH-4423
        max_participants=event.max_participants,
        registration_url=event.registration_url,
        registration_method=method,
        registered_count=registered,
        participants_count=event.participants_count or 0,  # MEH-4800
        spots_left=spots_left,
        is_active=bool(event.is_active),
        created_at=event.created_at or utc_now(),
    )


def _serialize_many(db: Session, events: list[Event]) -> list[EventOut]:
    """MEH-2763: one grouped count for the whole list, not one per row."""
    counts = registered_counts(db, event_ids=[ev.id for ev in events])  # type: ignore[misc]
    # Here, not at the top: registration_waitlist imports the emails and more.
    from app.services.registration_waitlist import paid_stopped_among

    closed = paid_stopped_among(db, events)
    shown = [_serialize(ev, counts.get(ev.id, 0)) for ev in events]  # type: ignore[call-overload]
    for out in shown:
        out.signup_closed = out.id in closed
    return shown
