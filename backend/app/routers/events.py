"""Events feature — sits on top of producers.

GET  /events                     list events (public, filterable)
GET  /events/upcoming            next N upcoming events
GET  /events/calendar.ics        the same rows as a calendar feed, by town
GET  /events/{id}                event detail
POST /events                     create event (producer only)
PUT  /events/{id}                update (owner only)
DELETE /events/{id}              delete (owner only)

MEH-458: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.
"""

from typing import Annotated, Any
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
)
from sqlalchemy.orm import Session, joinedload

from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_producer,
    require_verified_producer,
)
from app.constants import EVENT_CATEGORY_KEYS
from app.database import get_db
from app.models import Event, Producer, User
from app.rate_limit import limiter, public_read_key
from app.schemas.schemas import (
    EventCreate,
    EventFilters,
    EventCreatedOut,
    EventMineOut,
    EventOut,
    EventUpdate,
)
from app.services.listing_delivery_filters import _city_matches  # MEH-2602
from app.services.offer_supply import public_event_feed_query
from app.services.producer_listing import (  # MEH-2952
    is_live_owner_row,
    not_test_producer,
)
from app.utils.clock import israel_today
from app.services.event_feed import build_events_calendar
from app.services.registration_waitlist import paid_stopped  # MEH-3180
from app.services.event_views import _serialize, _serialize_many
from app.services import create_once
from app.services.registrations import owner_signup_rows
from app.services.event_writes import (
    created_before,
    _check_owner_text,
    create_event_for,
    update_event_row,
    delete_event_row,
)

router = APIRouter(tags=["events"])


# ============================================================
# Routes
# ============================================================


@router.get("/events", response_model=list[EventOut])
@limiter.limit("120/minute", key_func=public_read_key)
def list_events(
    request: Request,
    # MEH-2847: Query(), not Depends() — see EventFilters for why.
    filters: Annotated[EventFilters, Query()],
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> list[EventOut]:
    q = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.is_active.is_(True))
    )
    # MEH-1161: the public feed only lists events of approved producers — a
    # pending producer's event (business name included) must not go public
    # before the business is approved. Bypass: an admin, or the owner viewing
    # their own producer page (?producer_id=<own>), still sees pending events.
    is_admin = getattr(viewer, "role", None) == "admin"
    is_owner_view = (
        viewer is not None
        and filters.producer_id is not None
        and viewer.producer_id == filters.producer_id
    )
    if not (is_admin or is_owner_view):
        q = q.join(Producer, Event.producer_id == Producer.id).filter(
            Producer.status == "approved",
            not_test_producer(),  # MEH-2952: a test row's events stay out
        )
    if filters.producer_id:
        q = q.filter(Event.producer_id == filters.producer_id)
    if filters.city:
        q = q.filter(_city_matches(Event.city, filters.city))
    # MEH-2847: several categories → OR (IN). Blank values are dropped, so a
    # bare ?category= still means "no filter", exactly as before. Each value
    # is checked against EVENT_CATEGORY_KEYS and kept once, which also caps the
    # IN list at that set's size. An unknown value is not refused — it
    # matches nothing, as the single value did (an empty IN matches no row).
    given = [c for c in filters.category or [] if c]
    if given:
        known = [c for c in dict.fromkeys(given) if c in EVENT_CATEGORY_KEYS]
        q = q.filter(Event.category.in_(known))
    if filters.from_date:
        q = q.filter(Event.event_date >= filters.from_date)
    else:
        # Default: only show events from today onward
        # MEH-1883: `event_date` is a plain Date, so "upcoming" is a calendar
        # question and the calendar that matters is Israel's. Under UTC an
        # event happening TODAY dropped out of the feed at 21:00 the evening
        # before, because the server had already rolled to the next day.
        q = q.filter(Event.event_date >= israel_today())
    if filters.to_date:
        q = q.filter(Event.event_date <= filters.to_date)

    events = q.order_by(Event.event_date.asc(), Event.event_time.asc()).all()
    return _serialize_many(db, events)


@router.get("/events/upcoming", response_model=list[EventOut])
@limiter.limit("120/minute", key_func=public_read_key)
def upcoming_events(
    request: Request,
    limit: int = Query(3, ge=1, le=20),
    db: Session = Depends(get_db),
) -> list[EventOut]:
    events = (
        # MEH-1161: home-page cards are pure-public — approved producers only
        # (MEH-2952: no test businesses). The same rows as the map's switch.
        public_event_feed_query(db)
        .options(joinedload(Event.producer))
        .order_by(Event.event_date.asc(), Event.event_time.asc())
        .limit(limit)
        .all()
    )
    return _serialize_many(db, events)


# Sapir 28/12/2026: a calendar app subscribes to this address and reads it
# again by itself. HEAD too: some apps check the address before they subscribe.
# Declared BEFORE /events/{event_id}, like «mine» below.
@router.api_route(
    "/events/calendar.ics", methods=["GET", "HEAD"], include_in_schema=False
)
@limiter.limit("120/minute", key_func=public_read_key)
def events_calendar(
    request: Request,
    city: str | None = Query(None, max_length=80),
    db: Session = Depends(get_db),
) -> Response:
    return Response(
        content=build_events_calendar(db, (city or "").strip() or None),
        media_type="text/calendar; charset=utf-8",
        headers={"Cache-Control": "public, max-age=900", "X-Robots-Tag": "noindex"},
    )


# MEH-1405: owner-scoped list so a producer can manage her own events from the
# dashboard — includes inactive (canceled) events, unlike the public feed which
# filters is_active. Mirrors GET /experiences/mine (experiences.py:141). Declared
# BEFORE /events/{event_id} so "mine" isn't captured as a UUID path param.
@router.get("/events/mine", response_model=list[EventMineOut])
def list_my_events(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[EventMineOut]:
    events = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.producer_id == user.producer_id)
        .order_by(Event.event_date.desc(), Event.event_time.desc())
        .all()
    )
    signups = owner_signup_rows(db, event_ids=[ev.id for ev in events])  # type: ignore[misc]
    return [
        EventMineOut(**out.model_dump(), **signups.get(out.id, {}))
        for out in _serialize_many(db, events)
    ]


@router.get("/events/{event_id}", response_model=EventOut)
@limiter.limit("120/minute", key_func=public_read_key)
def get_event(
    request: Request,
    event_id: UUID,
    viewer: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> EventOut:
    event = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.id == event_id)
        .first()
    )
    if not event:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    # MEH-1161: a pending/rejected producer's event is not consented-to-public.
    # Strangers get 404 (not 403) so the UUID can't be used to enumerate queue
    # state — REUSES: backend/app/routers/producers.py:210-217 (MEH-254) and
    # the MEH-1001 cross-owner convention. Owner + admin still see it.
    # MEH-2952: a seeded test row's event is 404 the same way.
    if not is_live_owner_row(event.producer):
        is_admin = getattr(viewer, "role", None) == "admin"
        is_owner = viewer is not None and viewer.producer_id == event.producer_id
        if not (is_admin or is_owner):
            raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    out = _serialize(event)
    out.signup_closed = paid_stopped(db, event)  # MEH-3180
    return out


@router.post("/events", response_model=EventCreatedOut, status_code=201)
@limiter.limit("30/hour")  # MEH-3022
def create_event(
    request: Request,  # required by slowapi (MEH-3022)
    data: EventCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> EventCreatedOut:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="הפעולה זמינה רק לחשבון של בית עסק")
    once = create_once.look(request, db, Event, user.producer_id, Event.is_active)
    if once.saved is not None:
        return created_before(db, once)
    # MEH-4184: the owner's text gets the AI check (422 on REJECTED). Here and
    # not in create_event_for — the admin's on-behalf create shares that path.
    _check_owner_text(background_tasks, db, user, None, data.model_dump())
    with once.naming(db):
        return create_event_for(
            db,
            user.producer_id,  # type: ignore[arg-type]
            data,
            actor=user,
            background_tasks=background_tasks,
        )


@router.put("/events/{event_id}", response_model=EventOut)
@limiter.limit("60/hour")  # MEH-3022
def update_event(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3022 added the slowapi request
    request: Request,  # required by slowapi (MEH-3022)
    event_id: UUID,
    data: EventUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> EventOut:
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    # MEH-1001: 404 (not 403) on cross-owner access so a stranger can't
    # confirm another producer's event exists. Stays owner-only — admin
    # management lives on admin endpoints (REUSES producer_recipes.py:203-206).
    if event.producer_id != user.producer_id:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    _check_owner_text(  # MEH-4184 — before any attribute is written
        background_tasks, db, user, event, data.model_dump(exclude_unset=True)
    )
    return update_event_row(
        db, event, data, actor=user, background_tasks=background_tasks
    )


@router.delete("/events/{event_id}", response_model=None)
@limiter.limit("60/hour")  # MEH-3022
def delete_event(
    request: Request,  # required by slowapi (MEH-3022)
    event_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    event = db.query(Event).filter(Event.id == event_id).first()
    if not event:
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    is_owner = user.producer_id == event.producer_id
    is_admin = getattr(user, "role", None) == "admin"
    # MEH-1001: a stranger (non-owner, non-admin) gets 404 (not 403) so the
    # event's existence isn't leaked. Admin-override preserved (admin → 200).
    if not (is_owner or is_admin):
        raise HTTPException(status_code=404, detail="האירוע לא נמצא")
    delete_event_row(db, event, background_tasks)
    return {"detail": "Event deleted"}
