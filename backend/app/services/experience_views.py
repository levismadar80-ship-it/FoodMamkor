# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   experience_views
Purpose:  What a workshop looks like in an answer: the public shape, and the
          detail shape with the private fields.
Touches:  reads the workshop, its host, its dates and its sign-up counts.
Does NOT: decide who may see which shape: _serialize_detail goes only to the
          owner or an admin, and the caller checks that.
Related:  app/services/experience_writes.py, app/routers/experiences.py
History:  MEH-4467 (moved out of routers/experiences.py, no behaviour change)
"""

from typing import Any

from app.models import Experience, User
from app.services import course_meetings as course_svc
from app.services import experience_sessions as sessions_svc
from app.services.producer_images import first_image
from app.services.producer_listing import is_business_row
from app.services.registrations import registered_counts
from sqlalchemy.orm import object_session


def _compute_spots_left(ex: Experience, registered: int = 0) -> int | None:
    # MEH-2763: the host's own tally and the on-site sign-ups share the cap.
    if ex.max_participants is None:
        return None
    return max(0, ex.max_participants - (ex.participants_count or 0) - registered)  # type: ignore[return-value]


def _registered(ex: Experience) -> int:
    session = object_session(ex)
    if session is None:
        return 0
    return registered_counts(session, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[call-overload,list-item,no-any-return]


def _serialize_host(host: User | None) -> dict[str, Any] | None:
    """MEH-2476: the host + her business when that business is public
    (approved, kind='producer' — the same rule as is_business()). A pending
    business's page 404s for everyone else, so no link is built to it.

    MEH-4467: with a public business only the business is named. Her account's
    own name and id stay here: they were on no screen, but in every answer.
    `id` is the business's then, because an open page's parser requires one."""
    if host is None:
        return None
    producer = host.producer
    if not is_business_row(producer):  # MEH-2952: test rows too
        return {"id": host.id, "name": host.name}
    return {
        "id": producer.id,
        "name": producer.name,
        "producer_id": producer.id,
        "producer_slug": producer.slug,
        "producer_name": producer.name,
        "producer_phone": producer.phone,
        "avg_rating": producer.avg_rating or None,
        "reviews_count": producer.reviews_count or 0,
    }


def _sessions_out(ex: Experience, *, owner: bool = False) -> list[dict[str, Any]]:
    """MEH-3441: upcoming dates with places left; [] without dates.
    `owner` adds each date's people (MEH-3447) — detail shape only."""
    session = object_session(ex)
    if session is None or not sessions_svc.has_sessions(ex):
        return []
    return sessions_svc.public_list(session, ex, owner=owner)


def _host_image(host: User | None) -> str | None:
    producer = host.producer if host is not None else None
    if producer is None or not is_business_row(producer):
        return None
    return first_image(producer.images)


def _serialize_list(ex: Experience, registered: int | None = None) -> dict[str, Any]:
    """Public shape — no private fields (address, moderation context).
    `registered` (MEH-2763) comes from one grouped query on list routes; a
    single-row caller leaves it None and it is counted here."""
    if registered is None:
        registered = _registered(ex)
    return {
        "id": ex.id,
        "title": ex.title,
        "description": ex.description,
        "image_url": ex.image_url,
        "category": ex.category,
        "event_date": ex.event_date,
        "event_time": ex.event_time,
        "duration_minutes": ex.duration_minutes,
        "location_type": ex.location_type,
        "city": ex.city,
        "max_participants": ex.max_participants,
        "min_participants": ex.min_participants,
        "participants_count": ex.participants_count or 0,
        "registered_count": registered,
        # MEH-3441: a workshop with dates has places per date, not one pool.
        "spots_left": (
            None
            if sessions_svc.has_sessions(ex)
            else _compute_spots_left(ex, registered)
        ),
        "sessions": _sessions_out(ex),
        "course_meetings": course_svc.meetings_out(ex.course_meetings),  # type: ignore[arg-type]  # MEH-3898
        "registration_method": ex.registration_method or "site_form",
        "registration_url": ex.registration_url,
        "price_per_person": ex.price_per_person,
        "price_on_request": bool(ex.price_on_request),  # MEH-4423
        "is_recurring": bool(ex.is_recurring),
        "by_arrangement": bool(ex.by_arrangement),  # MEH-4019
        "recurring_schedule": ex.recurring_schedule,
        "status": ex.status,
        "host": _serialize_host(ex.host),
        # MEH-3894: the host business's photo — the row / card / page falls
        # back to it when the experience has no image of its own, the same
        # rule events have had since MEH-2546. Only for a public business.
        "owner_image_url": _host_image(ex.host),
        "created_at": ex.created_at,
    }


def _serialize_detail(ex: Experience, registered: int | None = None) -> dict[str, Any]:
    """Detail shape — adds private + moderation fields. Only return
    this to the owner or to an admin."""
    return {
        **_serialize_list(ex, registered),
        "sessions": _sessions_out(ex, owner=True),
        "address": ex.address,
        "requirements": ex.requirements,
        "included": ex.included,
        "allergens": ex.allergens,
        "lat": ex.lat,
        "lng": ex.lng,
        "is_active": bool(ex.is_active),  # MEH-1419
        "moderation_status": ex.moderation_status,
        "moderation_reason": ex.moderation_reason,
        "moderation_suggestion": ex.moderation_suggestion,
        "admin_feedback": ex.admin_feedback,
        "rejection_reason": ex.rejection_reason,
        "updated_at": ex.updated_at,
    }
