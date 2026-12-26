"""Events feature — sits on top of producers.

GET  /events                     list events (public, filterable)
GET  /events/upcoming            next N upcoming events
GET  /events/{id}                event detail
POST /events                     create event (producer only)
PUT  /events/{id}                update (owner only)
DELETE /events/{id}              delete (owner only)

MEH-458: Pydantic schemas live in app.schemas.schemas per ADR-006 R1.
"""

from datetime import date, timedelta
from typing import Annotated, Any, cast
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Query as OrmQuery
from sqlalchemy.orm import Session, joinedload, object_session

from app.limits import (
    EVENT_REPEAT_CAP_DETAIL,
    MAX_EVENT_REPEAT_WEEKS,
    MAX_UPCOMING_EVENTS,
    enforce_cap,
)
from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_producer,
    require_verified_producer,
)
from app.database import get_db
from app.models import Event, Producer, User
from app.rate_limit import limiter
from app.services import billing_ledger  # MEH-3179
from app.services import capabilities  # MEH-3180
from app.services import price_on_request  # MEH-4423
from app.schemas.schemas import (
    EventCreate,
    EventFilters,
    EventCreatedOut,
    EventOut,
    EventUpdate,
    event_end_time_problem,
)
from app.services import approved_edit_moderation  # MEH-4184
from app.services import indexnow  # MEH-2852
from app.services.booking_cancellations import (  # MEH-3227
    after_item_edit,
    cancel_item_signups,
    is_test_item,
    item_state,
)
from app.services.edit_conflict import EVENT_LINKED, merge_row_edit  # MEH-3625
from app.services.date_rules import refuse_past_date  # MEH-3224
from app.services.image_ownership import assert_own_new_images  # MEH-3247
from app.services.listing_delivery_filters import _city_matches  # MEH-2602
from app.services.producer_images import event_fallback_image  # MEH-4486
from app.services.producer_listing import (  # MEH-2952
    is_live_owner_row,
    not_test_producer,
)
from app.services import registration_waitlist  # MEH-4800
from app.services.registrations import (
    lock_item,
    refuse_too_few_places,  # MEH-2871
    method_problem,
    registered_counts,
)
from app.utils.clock import israel_today, utc_now

router = APIRouter(tags=["events"])


# MEH-1657: locked axis — an Event is a ONE-TIME thing on a date; a guided
# activity people sign up for is an Experience. The "workshop" and "tour"
# categories were removed here (6 -> 4) because they name exactly the Experience
# side of that axis, and offering them as Event categories is what made owners
# guess which surface to publish on. The Experience category set is separate
# (frontend/lib/event-categories.js EXPERIENCE_CATEGORIES) and still carries
# both words — deliberately. Hebrew wire values are intentionally absent from
# this comment so the absence assertion in the card greps clean.
# (wire value, label key under events.categories in messages). Order = the
# order of the form's options and the filter chips; the frontend reads this
# tuple from frontend/lib/server-constants.json (03/12/2026).
EVENT_CATEGORIES: tuple[tuple[str, str], ...] = (
    ("שוק", "market"),
    ("קטיף", "harvest"),
    ("טעימות", "tasting"),
    ("אחר", "other"),
)
VALID_CATEGORIES = {key for key, _ in EVENT_CATEGORIES}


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
        # MEH-2768: «איך נרשמים?» = WhatsApp / phone, and «או שאלה למארחת»,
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
    return [_serialize(ev, counts.get(ev.id, 0)) for ev in events]  # type: ignore[call-overload]


def _producer_phone(db: Session, producer_id: UUID) -> str | None:
    producer = db.get(Producer, producer_id)
    return producer.phone if producer else None  # type: ignore[return-value]


# ============================================================
# Routes
# ============================================================


def public_event_feed_query(db: Session) -> OrmQuery[Event]:
    """The rows GET /events lists for a stranger with no filter: active, an
    approved non-test business, today (Israel) onward (MEH-3824).

    `/events/upcoming` and the map's «אירועים» switch
    (services/offer_supply.py) build on this one. `list_events` keeps its
    own, because an admin or an owner viewing their own page bypasses the
    business gate there; tests/test_meh3824_offer_filters.py pins that the
    two agree.
    """
    return (
        db.query(Event)
        .join(Producer, Event.producer_id == Producer.id)
        .filter(
            Event.is_active.is_(True),
            Producer.status == "approved",
            not_test_producer(),
            Event.event_date >= israel_today(),
        )
    )


@router.get("/events", response_model=list[EventOut])
@limiter.limit("120/minute")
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
    # is checked against VALID_CATEGORIES and kept once, which also caps the
    # IN list at that set's size. An unknown value is not refused — it
    # matches nothing, as the single value did (an empty IN matches no row).
    given = [c for c in filters.category or [] if c]
    if given:
        known = [c for c in dict.fromkeys(given) if c in VALID_CATEGORIES]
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
@limiter.limit("120/minute")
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


# MEH-1405: owner-scoped list so a producer can manage her own events from the
# dashboard — includes inactive (canceled) events, unlike the public feed which
# filters is_active. Mirrors GET /experiences/mine (experiences.py:141). Declared
# BEFORE /events/{event_id} so "mine" isn't captured as a UUID path param.
@router.get("/events/mine", response_model=list[EventOut])
def list_my_events(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[EventOut]:
    events = (
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.producer_id == user.producer_id)
        .order_by(Event.event_date.desc(), Event.event_time.desc())
        .all()
    )
    return _serialize_many(db, events)


@router.get("/events/{event_id}", response_model=EventOut)
@limiter.limit("120/minute")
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
    return _serialize(event)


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
    # MEH-4184: the owner's text gets the AI check (422 on REJECTED). Here and
    # not in create_event_for — the admin's on-behalf create shares that path.
    _check_owner_text(background_tasks, db, user, None, data.model_dump())
    return create_event_for(
        db,
        user.producer_id,  # type: ignore[arg-type]
        data,
        actor=user,
        background_tasks=background_tasks,
    )


def _check_owner_text(
    background_tasks: BackgroundTasks,
    db: Session,
    user: User,
    event: Event | None,
    payload: dict[str, Any],
) -> None:
    """MEH-4184: the AI text check of an approved business's event."""
    producer = db.get(Producer, user.producer_id)
    test_cause = bool(
        producer is not None and (producer.is_test or getattr(user, "is_test", False))
    )
    approved_edit_moderation.check_item(
        background_tasks, producer, event, payload, "event", test_cause
    )


def _drop_signup_fields(event: Event) -> None:
    """MEH-4080: «בלי הרשמה» has no places and no sign-up link. A cap or a
    link left from an earlier method would still show «מוגבל ל-N משתתפים» on
    the page and capacity / the old link in the event's JSON-LD."""
    if event.registration_method == "none":
        event.max_participants = None  # type: ignore[assignment]
        event.registration_url = None  # type: ignore[assignment]
        event.participants_count = 0  # type: ignore[assignment]  # MEH-4800


def _lock_for_outside_count(db: Session, event: Event, changes: dict[str, Any]) -> None:
    """MEH-4800: null = unchanged (a NOT NULL column). A new number locks the
    row, so no sign-up lands between counting the places and offering them."""
    if changes.get("participants_count") is None:
        changes.pop("participants_count", None)
        return
    db.refresh(event, with_for_update={"of": Event})


def _outside_in_new_cap(event: Event, changes: dict[str, Any]) -> int:
    """MEH-4800: the off-site sign-ups a lower cap is refused for. Only while
    the owner's list shows her that number (active, on-site form, a cap already
    set); otherwise she would be refused for a number she cannot reach, and
    the cap trims it instead."""
    shown = (
        event.max_participants is not None
        and changes.get("is_active", event.is_active)
        and changes.get("registration_method", event.registration_method) == "site_form"
    )
    if not shown:
        return 0
    return int(changes.get("participants_count", event.participants_count) or 0)


def _trim_outside_to_cap(db: Session, event: Event) -> None:
    """MEH-4800: never more than the places the site's own sign-ups left.
    A number stored above them would swallow the next freed places, and the
    waiting list would hear of none."""
    cap = event.max_participants
    if cap is None or not event.participants_count:
        return
    registered = registered_counts(db, event_ids=[event.id]).get(event.id, 0)  # type: ignore[call-overload,list-item]
    left = max(0, int(cap) - registered)
    if event.participants_count > left:
        event.participants_count = left


def _repeat_dates(data: EventCreate) -> list[date]:
    """MEH-4082: the date of each event one save creates — event_date, then
    every 7 days up to repeat_weekly_until inclusive. One date without it."""
    until = data.repeat_weekly_until
    if until is None:
        return [data.event_date]
    if until <= data.event_date:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "repeat_until_not_after_start",
                "message": "התאריך האחרון צריך להיות אחרי תאריך האירוע.",
            },
        )
    if until > data.event_date + timedelta(weeks=MAX_EVENT_REPEAT_WEEKS):
        raise HTTPException(
            status_code=422,
            detail={
                "code": "repeat_too_long",
                "message": f"אפשר לבחור עד {MAX_EVENT_REPEAT_WEEKS} שבועות מתאריך האירוע.",
            },
        )
    weeks = (until - data.event_date).days // 7
    return [data.event_date + timedelta(weeks=k) for k in range(weeks + 1)]


def _enforce_upcoming_cap(db: Session, producer_id: UUID, adding: int) -> None:
    """MEH-3022: cap on UPCOMING events — past ones are history and never
    count. MEH-4082: a weekly repeat adds `adding` at once, all or none."""
    upcoming = (
        db.query(Event)
        .filter(
            Event.producer_id == producer_id,
            Event.event_date >= israel_today(),
            Event.is_active.is_(True),
        )
        .count()
    )
    enforce_cap(upcoming, "events")
    if upcoming + adding > MAX_UPCOMING_EVENTS:
        raise HTTPException(status_code=409, detail=EVENT_REPEAT_CAP_DETAIL)


def _new_event_row(producer_id: UUID, data: EventCreate, day: date) -> Event:
    """One event row from the create body, on `day` (MEH-4082: each week of a
    repeat is the same event on its own date)."""
    event = Event(
        producer_id=producer_id,
        title=data.title,
        description=data.description,
        event_date=day,
        event_time=data.event_time,
        end_time=data.end_time,
        location=data.location,
        city=data.city,
        lat=data.lat,
        lng=data.lng,
        image_url=data.image_url,
        category=data.category,
        price=data.price or 0,
        price_on_request=data.price_on_request,  # MEH-4423
        max_participants=data.max_participants,
        registration_url=data.registration_url,
        registration_method=data.registration_method,
        is_active=True,
    )
    _drop_signup_fields(event)  # MEH-4080
    return event


def create_event_for(
    db: Session,
    producer_id: UUID,
    data: EventCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
) -> EventCreatedOut:
    """Create an event for `producer_id`. MEH-3873: the ONE create path — the
    owner's POST /events and the admin's POST /admin/producers/{id}/events
    (routers/admin_business_content.py) both land here, so every rule below
    holds for both. `actor` is who pressed save (image-ownership check);
    the caller has already decided that `actor` may write for `producer_id`."""
    if data.category not in VALID_CATEGORIES:
        raise HTTPException(
            status_code=400,
            # MEH-1943 chunk 2: the allowed set moves to params, never the message.
            detail={
                "code": "invalid_event_category",
                "message": "קטגוריה לא תקינה",
                "params": {"allowed": sorted(VALID_CATEGORIES)},
            },
        )
    # MEH-3224 (D6): a past date would publish a dead event and fire the
    # new-event alert to every follower.
    refuse_past_date(data.event_date, at=data.event_time)
    assert_own_new_images(actor, data.image_url)  # MEH-3247
    if data.price_on_request:  # MEH-4423: «מחיר בפנייה» holds no price
        data.price = 0
    dates = _repeat_dates(data)  # MEH-4082
    _enforce_upcoming_cap(db, producer_id, len(dates))
    # MEH-2763: the method's prerequisite (mobile / phone / URL).
    problem = method_problem(
        data.registration_method,
        phone=_producer_phone(db, producer_id),
        registration_url=data.registration_url,
    )
    if problem:
        raise HTTPException(status_code=422, detail=problem)

    # MEH-3180: a priced sign-up through the site's form is a paid tool.
    capabilities.require_paid_signup(
        db,
        producer_id,
        price=data.price,
        method=data.registration_method,
        on_request=data.price_on_request,  # MEH-4423
    )

    rows = [_new_event_row(producer_id, data, day) for day in dates]
    db.add_all(rows)  # MEH-4082: one commit — every week, or none
    db.commit()
    event = rows[0]
    db.refresh(event)
    # Reload with producer relation for serialization
    event = (
        db.query(Event)  # type: ignore[assignment]
        .options(joinedload(Event.producer))
        .filter(Event.id == event.id)
        .first()
    )

    # MEH-54: notify favoriting users who opted in for new-event alerts.
    # MEH-4082: one alert for a weekly repeat, about its first week.
    from app.routers.alerts import AlertContent, fire_alerts

    producer_name = event.producer.name if event.producer else ""
    # MEH-4181: a draft's event (built by the admin before the business said
    # yes) is not public; its followers hear nothing until the page is live.
    if event.producer is not None and event.producer.status == "draft":
        return EventCreatedOut(**_serialize(event).model_dump(), repeat_count=len(rows))
    background_tasks.add_task(
        fire_alerts,
        db,
        producer_id,
        "new_event",
        AlertContent(
            title=f"אירוע חדש: {data.title}",
            body=", ".join(p for p in (producer_name, data.city) if p)
            + f"\n{data.event_date}",
            url=f"/events/{event.id}",
        ),
    )
    # MEH-2852: a new public page (an approved business's events only).
    if indexnow.is_public_owner(event.producer):
        # MEH-4082: one ping for all the weeks, not one per row.
        indexnow.schedule(
            background_tasks, [u for row in rows for u in indexnow.event_urls(row.id)]
        )
    return EventCreatedOut(**_serialize(event).model_dump(), repeat_count=len(rows))


def _cap_event_returning_to_upcoming(
    db: Session, event: Event, changes: dict[str, Any]
) -> None:
    """MEH-3022: a PUT that brings an event back into the upcoming set
    (reactivate, or move a past date to today or later) takes a slot, so it
    meets the same cap as POST. Otherwise cancel-create-reactivate repeats
    past the cap. An edit to an event that is already counted is free."""
    today = israel_today()
    was_counted = bool(event.is_active) and event.event_date >= today
    will_count = (
        bool(changes.get("is_active", event.is_active))
        and (changes.get("event_date") or event.event_date) >= today
    )
    if will_count and not was_counted:
        enforce_cap(
            db.query(Event)
            .filter(
                Event.producer_id == event.producer_id,
                Event.event_date >= today,
                Event.is_active.is_(True),
            )
            .count(),
            "events",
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


def update_event_row(
    db: Session,
    event: Event,
    data: EventUpdate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
) -> EventOut:
    """Apply an edit to `event`. MEH-3873: the ONE update path — the owner's
    PUT /events/{id} and the admin's PUT /admin/events/{id} both land here.
    The caller has already decided that `actor` may edit this event."""
    lock_item(db, event)
    data = merge_row_edit(  # MEH-3625
        db, event, data, EventOut, linked=EVENT_LINKED, read=_serialize
    )
    changes = data.model_dump(exclude_unset=True)
    price_on_request.reconcile(changes, "price", 0)  # MEH-4423
    # MEH-3224 (D6): moving an event INTO the past is refused; an edit that
    # leaves the stored date alone is not.
    refuse_past_date(
        changes.get("event_date", event.event_date),
        event.event_date,  # type: ignore[arg-type]
        at=changes.get("event_time", event.event_time),
        old_at=event.event_time,  # type: ignore[arg-type]
    )
    assert_own_new_images(actor, changes.get("image_url"), event.image_url)  # MEH-3247
    # MEH-2469: a PUT may carry only one of the pair, so the end-time rule is
    # checked against the values the row will hold after the update — never
    # against the payload alone.
    problem = event_end_time_problem(
        changes.get("event_time", event.event_time),
        changes.get("end_time", event.end_time),
    )
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    # MEH-2763: checked only when the edit touches the method or its URL, so a
    # stored pair that no longer holds (the phone changed since) never blocks
    # an unrelated edit.
    if "registration_method" in changes and changes["registration_method"] is None:
        changes.pop("registration_method")  # NOT NULL column — null = unchanged
    _lock_for_outside_count(db, event, changes)  # MEH-4800
    # A form re-sends both fields on every save; a value equal to the stored
    # one is not a change (legacy rows got their method from the backfill).
    method_changed = (
        changes.get("registration_method", event.registration_method)
        != event.registration_method
    )
    url_changed = (
        changes.get("registration_url", event.registration_url)
        != event.registration_url
    )
    if method_changed or url_changed:
        method_issue = method_problem(
            changes.get("registration_method") or event.registration_method,  # type: ignore[arg-type]
            phone=_producer_phone(db, event.producer_id),  # type: ignore[arg-type]
            registration_url=changes.get("registration_url", event.registration_url),
        )
        if method_issue:
            raise HTTPException(status_code=422, detail=method_issue)
    refuse_too_few_places(  # MEH-2871
        db,
        changes,
        event_id=event.id,  # type: ignore[arg-type]
        stored_max=event.max_participants,
        outside=_outside_in_new_cap(event, changes),  # MEH-4800
    )
    _cap_event_returning_to_upcoming(db, event, changes)  # MEH-3022
    # MEH-3180: an edit that MAKES the event a paid site sign-up asks, and so
    # does a later date or a higher price; the rest stays editable.
    capabilities.require_paid_signup(
        db,
        event.producer_id,
        price=changes.get("price", event.price),
        method=changes.get("registration_method", event.registration_method),
        running=capabilities.is_running(
            changes.get("is_active", event.is_active),
            changes.get("event_date", event.event_date),
        ),
        was_price=event.price,
        was_method=event.registration_method,
        on_request=changes.get("price_on_request", event.price_on_request),  # MEH-4423
        was_on_request=event.price_on_request,
        was_running=capabilities.is_running(event.is_active, event.event_date),
        date=changes.get("event_date", event.event_date),
        was_date=event.event_date,
    )
    before = item_state(event)
    outside_before = int(event.participants_count or 0)
    for field, value in changes.items():
        if field == "category" and value not in VALID_CATEGORIES:
            raise HTTPException(status_code=400, detail="קטגוריה לא תקינה")
        setattr(event, field, value)
    _drop_signup_fields(event)  # MEH-4080
    _trim_outside_to_cap(db, event)
    # MEH-3227: cancelled → sign-ups cancelled; moved → registrants told.
    after_item_edit(db, event, before, background_tasks, is_test_item(event))
    registration_waitlist.offer_after_outside_drop(  # MEH-4800
        db, event, background_tasks, before=outside_before
    )
    db.commit()
    db.refresh(event)
    event = cast(  # re-read of the row just committed
        Event,
        db.query(Event)
        .options(joinedload(Event.producer))
        .filter(Event.id == event.id)
        .first(),
    )
    # MEH-2852: edited or cancelled (is_active) — the page changed either way.
    if indexnow.is_public_owner(event.producer):
        indexnow.schedule(background_tasks, indexnow.event_urls(event.id))
    return _serialize(event)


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


def delete_event_row(
    db: Session, event: Event, background_tasks: BackgroundTasks
) -> None:
    """Delete `event` and commit. The one delete path: the owner's and the
    admin's DELETE /events/{id} and the admin MCP tool
    (services/mcp_admin_draft_sections.py). The caller has already decided
    that the actor may delete this event."""
    event_id = event.id
    lock_item(db, event)
    # MEH-2852: read before the delete — the page goes with the row.
    was_public = indexnow.is_public_owner(event.producer)
    # MEH-3227: registrants are told before the cascade removes their rows.
    cancel_item_signups(db, event, background_tasks, is_test_item(event))
    # MEH-3179: sign-ups for an upcoming event that is deleted never happen.
    billing_ledger.void_item_registrations(db, event, kind="event_registration")
    db.delete(event)
    db.commit()
    if was_public:
        indexnow.schedule(background_tasks, indexnow.event_urls(event_id))
