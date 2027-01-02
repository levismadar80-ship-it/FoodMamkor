# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   event_writes
Purpose:  Create, edit and delete an event, with every rule that goes with it
          (dates, caps, sign-up method, payment, cancelled sign-ups). The one
          path for the dashboard, the admin and the AI apps.
Touches:  events, and through its helpers the sign-ups, the waiting list, the
          billing ledger and the search-engine ping. Commits.
Does NOT: decide who may write: the caller has checked that already. Knows no
          route, rate limit or login.
Related:  app/routers/events.py, app/routers/admin_business_content.py,
          app/services/mcp_owner_events.py, app/services/event_views.py
History:  MEH-4467 (moved out of routers/events.py, no behaviour change)
"""

from datetime import date, timedelta
from typing import Any, cast
from uuid import UUID

from app.constants import EVENT_CATEGORY_KEYS
from app.limits import (
    EVENT_REPEAT_CAP_DETAIL,
    MAX_EVENT_REPEAT_WEEKS,
    MAX_UPCOMING_EVENTS,
    enforce_cap,
)
from app.models import Event, Producer, User
from app.schemas.schemas import (
    EventCreate,
    EventCreatedOut,
    EventOut,
    EventUpdate,
    event_end_time_problem,
)
from app.services import (
    approved_edit_moderation,
    billing_ledger,
    capabilities,
    indexnow,
    price_on_request,
    registration_waitlist,
)
from app.services.booking_cancellations import (
    after_item_edit,
    cancel_item_signups,
    is_test_item,
    item_state,
)
from app.services.create_once import CreateOnce
from app.services.date_rules import refuse_past_date
from app.services.edit_conflict import EVENT_LINKED, merge_row_edit
from app.services.event_views import _serialize
from app.services.image_ownership import assert_own_new_images
from app.services.registrations import (
    lock_item,
    method_problem,
    refuse_too_few_places,
    registered_counts,
)
from app.utils.clock import israel_today
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session, joinedload


def _producer_phone(db: Session, producer_id: UUID) -> str | None:
    producer = db.get(Producer, producer_id)
    return producer.phone if producer else None  # type: ignore[return-value]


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
    left: int = max(0, int(cap) - registered)
    if event.participants_count > left:
        event.participants_count = left  # type: ignore[assignment]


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
    count. MEH-4082: a weekly repeat adds `adding` at once, all or none.
    The business's row is held first, so two saves at once are counted one
    after the other (MEH-4900)."""
    db.query(Producer.id).filter(Producer.id == producer_id).with_for_update().first()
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


def create_event_for(  # noqa: PLR0913 — the save, its actor, its tasks, its dry run
    db: Session,
    producer_id: UUID,
    data: EventCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
    dry_run: bool = False,
) -> EventCreatedOut:
    """Create an event for `producer_id`. MEH-3873: the ONE create path — the
    owner's POST /events and the admin's POST /admin/producers/{id}/events
    (routers/admin_business_content.py) both land here, so every rule below
    holds for both. `actor` is who pressed save (image-ownership check);
    the caller has already decided that `actor` may write for `producer_id`.
    `dry_run`: every check and the event as it would be saved, flushed and not
    committed; the caller rolls back (services/mcp_confirm_token.py)."""
    if data.category not in EVENT_CATEGORY_KEYS:
        raise HTTPException(
            status_code=400,
            # MEH-1943 chunk 2: the allowed set moves to params, never the message.
            detail={
                "code": "invalid_event_category",
                "message": "קטגוריה לא תקינה",
                "params": {"allowed": sorted(EVENT_CATEGORY_KEYS)},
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
    if dry_run:
        db.flush()
        db.refresh(rows[0])  # as stored: a price is rounded there
        return EventCreatedOut(
            **_serialize(rows[0]).model_dump(), repeat_count=len(rows)
        )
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
    from app.services.alert_sends import fire_alerts
    from app.schemas.schemas import AlertContent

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


def created_before(db: Session, once: CreateOnce[Event]) -> EventCreatedOut:
    """The same answer again, for a create the browser sent twice."""
    return EventCreatedOut(
        **_serialize(once.saved).model_dump(),  # type: ignore[arg-type]  # only called with a saved row
        repeat_count=once.count(db, MAX_EVENT_REPEAT_WEEKS + 1),
    )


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


def update_event_row(  # noqa: PLR0913 — as create_event_for
    db: Session,
    event: Event,
    data: EventUpdate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
    dry_run: bool = False,  # as in create_event_for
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
    for field, value in changes.items():
        if field == "category" and value not in EVENT_CATEGORY_KEYS:
            raise HTTPException(status_code=400, detail="קטגוריה לא תקינה")
        setattr(event, field, value)
    _drop_signup_fields(event)  # MEH-4080
    _trim_outside_to_cap(db, event)
    if dry_run:
        db.flush()
        db.refresh(event)
        return _serialize(event)
    # MEH-3227: cancelled → sign-ups cancelled; moved → registrants told.
    after_item_edit(db, event, before, background_tasks, is_test_item(event))
    # MEH-4800, MEH-4467 (25): a lower off-site number, a higher cap or none.
    offers = registration_waitlist.offer_open_places(db, event)
    db.commit()
    registration_waitlist.queue_offers(background_tasks, offers)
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
