# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3873 PR)
"""
Module:   admin_business_content
Purpose:  Admin creates and edits a business's events and experiences on its
          behalf, with the business's written consent confirmed on every save
          (the box on the form → `owner_consent: true`).
Touches:  events, experiences (through the owner's own write functions);
          the admin audit log (the consent is recorded on the audit row).
Does NOT: Hold any rule about what a valid event or experience is. Every check
          (category, past date, sign-up method, caps, paid sign-up, image
          ownership, moderation) lives in routers/events.py create_event_for /
          update_event_row and routers/experiences.py submit_experience_for /
          update_experience_row, which the owner's routes call too, so the
          admin and the owner can never disagree. Delete stays on the owner
          routes, which already let an admin through (events.py delete_event,
          experiences.py delete_experience).
Related:  routers/admin_producer_locations.py (the same on-behalf shape for
          locations), services/admin_audit.py note(), schemas/admin_on_behalf.py.
History:  MEH-3873 (creation — 25/11, משק פורר: a business built in the admin,
          with no owner account yet, could not get its pick-your-own day or
          its Thursday market on the page); MEH-3876 (GET of the business's
          experiences, for the admin edit page's experiences panel);
          MEH-4181 (an ownerless draft's event saves without the consent box:
          the business approves page + event together at «פרסום העמוד»,
          producer_draft_preview.publish_draft_with_consent; until then the
          event is out of every public read, which gates on `approved`).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload

from app.auth import require_admin
from app.database import get_db
from app.models import Event, Experience, Producer, User
from app.api_errors import api_error_detail
from app.rate_limit import limiter
from app.services.event_views import _serialize_many
from app.services.event_writes import (
    create_event_for,
    created_before,
    update_event_row,
)
from app.services.experience_views import _serialize_detail
from app.services.experience_writes import (
    LIVE_WORKSHOP,
    submit_experience_for,
    update_experience_row,
)
from app.routers.producer_draft_preview import _ownerless_draft
from app.schemas.admin_on_behalf import (
    AdminEventCreate,
    AdminEventUpdate,
    AdminExperienceCreate,
    AdminExperienceUpdate,
    without_consent,
)
from app.schemas.schemas import (
    EventCreate,
    EventCreatedOut,
    EventOut,
    EventUpdate,
    ExperienceCreate,
    ExperienceDetailOut,
    ExperienceUpdate,
)
from app.services.business_owner import owner_account
from app.services import admin_audit
from app.services import create_once
from app.services.registrations import registered_counts
from app.services.producer_queries import get_producer_or_404

router = APIRouter(tags=["admin-business-content"])

_NO_EVENT = "האירוע לא נמצא"
_NO_EXPERIENCE = "החוויה לא נמצאה"
# An experience is keyed on a person (experiences.host_user_id, NOT NULL), so a
# business with no owner account cannot host one yet. An event is keyed on the
# business and has no such limit.
_NO_OWNER_FOR_EXPERIENCE = (
    "לבית העסק עוד אין חשבון בעלים, ולכן אי אפשר להוסיף לו חוויה. אפשר להוסיף אירוע."
)


def _record_consent(admin: User) -> None:
    """The audit row already says who, when, which route and which target;
    this adds that the business agreed (MEH-3306 keeps only bools/codes)."""
    admin_audit.note(admin, after={"owner_consent": True})


def _check_event_consent(db: Session, producer: Producer, consent: bool | None) -> None:
    """MEH-4181: the consent box may be left out only on an ownerless draft
    (status draft, no owner account). Such a draft is not public, and its
    events go live with it when the admin publishes it with the business's
    written consent. Any other business: the box, as before (MEH-3873).

    Without the box the row is re-read FOR UPDATE — the same producers-row
    lock a claim and publish-with-consent take — so neither can land between
    this check and the save's commit."""
    if consent is None:
        db.refresh(producer, with_for_update=True)
    if consent is None and not _ownerless_draft(db, producer):
        raise HTTPException(
            status_code=422,
            # MEH-4181: the one refusal the schema no longer gives for an event.
            detail=api_error_detail(
                "owner_consent_required", "צריך לסמן שבית העסק אישר בכתב"
            ),
        )


def _record_event_consent(admin: User, consent: bool | None) -> None:
    if consent:
        _record_consent(admin)
    else:
        admin_audit.note(admin, after={"draft_pending_consent": True})


# ---------- Events ----------


@router.get("/admin/producers/{producer_id}/events", response_model=list[EventOut])
def admin_list_business_events(
    producer_id: UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[EventOut]:
    """Every event of the business, past and cancelled included, newest
    first — the list the owner sees on her dashboard (events.py list_my_events)."""
    get_producer_or_404(db, producer_id)
    events = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.producer_id == producer_id)
        .order_by(Event.event_date.desc(), Event.event_time.desc())
        .all()
    )
    return _serialize_many(db, events)


@router.post(
    "/admin/producers/{producer_id}/events",
    response_model=EventCreatedOut,
    status_code=201,
)
@limiter.limit("120/hour")
def admin_create_business_event(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,  # required by slowapi
    producer_id: UUID,
    data: AdminEventCreate,
    background_tasks: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> EventCreatedOut:
    _check_event_consent(db, get_producer_or_404(db, producer_id), data.owner_consent)
    once = create_once.look(request, db, Event, producer_id, Event.is_active)
    if once.saved is not None:
        return created_before(db, once)
    with once.naming(db):
        out = create_event_for(
            db,
            producer_id,
            EventCreate.model_validate(without_consent(data)),
            actor=admin,
            background_tasks=background_tasks,
        )
    _record_event_consent(admin, data.owner_consent)
    return out


@router.put("/admin/events/{event_id}", response_model=EventOut)
@limiter.limit("120/hour")
def admin_update_business_event(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,  # required by slowapi
    event_id: UUID,
    data: AdminEventUpdate,
    background_tasks: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> EventOut:
    event = db.query(Event).filter(Event.id == event_id).first()
    if event is None:
        raise HTTPException(
            status_code=404, detail=api_error_detail("event_not_found", _NO_EVENT)
        )
    _check_event_consent(
        db, get_producer_or_404(db, event.producer_id), data.owner_consent
    )
    out = update_event_row(
        db,
        event,
        EventUpdate.model_validate(without_consent(data)),
        actor=admin,
        background_tasks=background_tasks,
    )
    _record_event_consent(admin, data.owner_consent)
    return out


# ---------- Experiences ----------


@router.get(
    "/admin/producers/{producer_id}/experiences",
    response_model=list[ExperienceDetailOut],
)
def admin_list_business_experiences(
    producer_id: UUID,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """MEH-3876: every experience hosted by an account of the business, in
    every status (pending, approved, rejected, cancelled), newest first — the
    list the owner sees (experiences.py list_my_experiences), widened from one
    host to the business's accounts. A business with no account has none."""
    get_producer_or_404(db, producer_id)
    hosts = db.query(User.id).filter(User.producer_id == producer_id)
    rows = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.host_user_id.in_(hosts))
        .order_by(Experience.created_at.desc())
        .all()
    )
    counts = registered_counts(db, experience_ids=[ex.id for ex in rows])  # type: ignore[misc]
    return [_serialize_detail(ex, counts.get(ex.id, 0)) for ex in rows]  # type: ignore[call-overload]


@router.post(
    "/admin/producers/{producer_id}/experiences",
    response_model=ExperienceDetailOut,
    status_code=201,
)
@limiter.limit("60/hour")
def admin_create_business_experience(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,  # required by slowapi
    producer_id: UUID,
    data: AdminExperienceCreate,
    background_tasks: BackgroundTasks,  # MEH-4150
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    get_producer_or_404(db, producer_id)
    host = owner_account(db, producer_id)
    if host is None:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "admin_experience_needs_owner", _NO_OWNER_FOR_EXPERIENCE
            ),
        )
    once = create_once.look(request, db, Experience, host.id, *LIVE_WORKSHOP)
    if once.saved is not None:
        return _serialize_detail(once.saved)
    with once.naming(db):
        out = submit_experience_for(
            db,
            host,
            ExperienceCreate.model_validate(without_consent(data)),
            actor=admin,
            background_tasks=background_tasks,
        )
    _record_consent(admin)
    return out


@router.put("/admin/experiences/{experience_id}", response_model=ExperienceDetailOut)
@limiter.limit("120/hour")
def admin_update_business_experience(  # noqa: PLR0913 — all args are FastAPI-injected
    request: Request,  # required by slowapi
    experience_id: UUID,
    data: AdminExperienceUpdate,
    background_tasks: BackgroundTasks,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    owner_shape = ExperienceUpdate.model_validate(without_consent(data))
    ex = db.query(Experience).filter(Experience.id == experience_id).first()
    if ex is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("experience_not_found", _NO_EXPERIENCE),
        )
    out = update_experience_row(
        db, ex, owner_shape, actor=admin, background_tasks=background_tasks
    )
    _record_consent(admin)
    return out
