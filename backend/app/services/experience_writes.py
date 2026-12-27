# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   experience_writes
Purpose:  Create and edit a workshop, with every rule that goes with it (dates
          and meetings, by arrangement, places, sign-up method, payment, the
          text check). The one path for the dashboard, the admin and the AI
          apps.
Touches:  experiences and their dates, and through its helpers the sign-ups,
          the waiting list, the billing ledger and the emails. Commits.
Does NOT: decide who may write: the caller has checked that already. Knows no
          route, rate limit or login.
Related:  app/routers/experiences.py, app/routers/admin_business_content.py,
          app/services/mcp_owner_workshops.py, app/services/experience_views.py
History:  MEH-4467 (moved out of routers/experiences.py, no behaviour change)
"""

from typing import Any, cast
from uuid import UUID

from app.limits import enforce_cap
from app.models import Experience, User
from app.schemas.schemas import ExperienceCreate, ExperienceDetailOut, ExperienceUpdate
from app.services import capabilities, indexnow, price_on_request
from app.services import course_meetings as course_svc
from app.services import experience_interest as interest_svc
from app.services import experience_sessions as sessions_svc
from app.services.booking_cancellations import (
    after_item_edit,
    cancel_session_signups,
    is_test_item,
    item_state,
    notify_course_changed,
)
from app.services.content_publish import publish_experience
from app.services.date_rules import refuse_past_date
from app.services.edit_conflict import EXPERIENCE_LINKED, merge_row_edit
from app.services.experience_moderation import validate_experience
from app.services.experience_notifications import (
    host_test_cause,
    notify_admin_edit_waiting,
    notify_admin_new_submission,
)
from app.services.experience_views import _serialize_detail
from app.services.image_ownership import assert_own_new_images
from app.services.moderation_common import auto_publishable
from app.services.registration_waitlist import offer_open_places, queue_offers
from app.services.registrations import (
    lock_item,
    method_problem,
    refuse_too_few_places,
    registered_counts,
)
from app.utils.clock import israel_today
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session, joinedload


def _host_phone(db: Session, user_id: UUID) -> str | None:
    """The business phone a whatsapp / phone sign-up would reach."""
    user = db.get(User, user_id)
    producer = user.producer if user else None
    return producer.phone if producer else None


def _is_public(ex: Experience) -> bool:
    """MEH-2852: ``visible_experiences_query`` as a predicate on one loaded row —
    the detail page a search engine indexes. ``is_active`` and the date are
    listing-only filters (see that docstring), so they are not part of it."""
    host = ex.host
    return ex.status == "approved" and indexnow.is_public_business(  # type: ignore[return-value]
        host.producer if host else None
    )


# A workshop its host cancelled or the admin turned down is not the answer to a
# repeated create (services/create_once.py).
LIVE_WORKSHOP = (Experience.is_active, Experience.status != "rejected")


def _enforce_workshop_cap(db: Session, host_id: Any) -> None:
    """MEH-3022: cap on upcoming (or recurring) experiences this host holds;
    rejected ones never reach the page and do not count."""
    enforce_cap(
        db.query(Experience)
        .filter(
            Experience.host_user_id == host_id,
            Experience.status != "rejected",
            (Experience.event_date >= israel_today())
            | Experience.is_recurring.is_(True),
        )
        .count(),
        "experiences",
    )


def submit_experience_for(  # noqa: PLR0913 — the save, its actor, its tasks, its dry run
    db: Session,
    host: User,
    data: ExperienceCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
    dry_run: bool = False,
) -> dict[str, Any]:
    """
    MEH-3873: the ONE create path — the owner's POST /experiences and the
    admin's POST /admin/producers/{id}/experiences (host = the business's
    owner account, routers/admin_business_content.py) both land here. The
    caller has already decided that `actor` may write for `host`. An
    admin-written experience goes through the same moderation and the same
    approval queue as the owner's (reviewer, MEH-3873: approving it there is
    what sends the host email and the IndexNow ping).

    Submit a new experience. Flow:
      1. Normalize + hand off to Claude via validate_experience
      2. REJECTED → HTTP 400 (blocked, nothing persisted)
      3. APPROVED by the model → published at once, no admin email
         (MEH-4150, Sapir 02/12). FLAGGED, or an APPROVED the AI never gave
         (fail-open) → persist as status=pending, admin will review
      4. moderation_status is stored so admins see Claude's signal

    `dry_run`: every check but Claude's, no commit; the caller rolls back
    (services/mcp_confirm_token.py).
    """
    if _min_above_max(data.min_participants, data.max_participants):
        raise HTTPException(status_code=422, detail=_MIN_ABOVE_MAX_DETAIL)
    _by_arrangement_create(data)  # MEH-4019
    if data.price_on_request:  # MEH-4423: «מחיר בפנייה» holds no price
        data.price_per_person = None
    # MEH-3224 (D6). A recurring one goes on after today's hour, and a course's
    # meetings are checked one by one (course_meetings.normalise_meetings).
    refuse_past_date(
        data.event_date,
        at=None if data.is_recurring or data.course_meetings else data.event_time,
    )
    assert_own_new_images(actor, data.image_url)  # MEH-3247
    # MEH-2763: the method's prerequisite (mobile / phone / URL).
    problem = method_problem(
        data.registration_method,
        phone=_host_phone(db, host.id),  # type: ignore[arg-type]
        registration_url=data.registration_url,
    )
    if problem:
        raise HTTPException(status_code=422, detail=problem)
    # MEH-3180: a priced sign-up through the site's form is a paid tool.
    capabilities.require_paid_signup(
        db,
        host.producer_id,
        price=data.price_per_person,
        method=data.registration_method,
        on_request=data.price_on_request,  # MEH-4423
    )

    # Before the model reads the text, so a host at her cap spends no reading.
    _enforce_workshop_cap(db, host.id)
    verdict: dict[str, Any] = (
        {"status": "FLAGGED"}
        if dry_run
        else validate_experience(data.model_dump(mode="json"))
    )
    if verdict["status"] == "REJECTED":
        raise HTTPException(
            status_code=400,
            detail={
                "error": "experience_rejected",
                "reason": verdict.get("reason") or "התוכן לא מתאים לפלטפורמה",
            },
        )

    # Two sends at once are counted in turn: the host's row is held for the
    # count and the insert, never while the model reads (MEH-4900).
    db.query(User.id).filter(User.id == host.id).with_for_update(key_share=True).first()
    _enforce_workshop_cap(db, host.id)

    # MEH-3898: a course signs up once, against its first meeting.
    meetings = course_svc.normalise_meetings(
        [m.model_dump() for m in data.course_meetings or []], None
    )
    course_svc.refuse_with_recurring(meetings is not None, data.is_recurring)
    start_date, start_time = (
        course_svc.first(meetings) if meetings else (data.event_date, data.event_time)
    )
    ex = Experience(
        title=data.title.strip(),
        description=data.description.strip(),
        image_url=data.image_url,
        category=data.category,
        host_user_id=host.id,
        event_date=start_date,
        event_time=start_time,
        duration_minutes=data.duration_minutes,
        location_type=data.location_type,
        city=data.city,
        address=data.address,
        lat=data.lat,
        lng=data.lng,
        max_participants=data.max_participants,
        min_participants=data.min_participants,
        participants_count=0,
        price_per_person=data.price_per_person,
        price_on_request=data.price_on_request,  # MEH-4423
        requirements=data.requirements,
        included=data.included,
        allergens=data.allergens,
        is_recurring=data.is_recurring,
        by_arrangement=data.by_arrangement,  # MEH-4019
        recurring_schedule=data.recurring_schedule,
        # MEH-3441: dates only on a recurring workshop.
        sessions=(
            sessions_svc.normalise(
                [x.model_dump() for x in data.sessions], None, data.max_participants
            )
            if data.is_recurring and data.sessions
            else None
        ),
        course_meetings=meetings,
        registration_method=data.registration_method,
        registration_url=data.registration_url,
        status="pending",
        moderation_status=verdict["status"],
        moderation_reason=verdict.get("reason"),
        moderation_suggestion=verdict.get("suggestion"),
    )
    db.add(ex)
    if dry_run:
        db.flush()
        db.refresh(ex)  # as stored: a price is rounded there
        return _serialize_detail(ex)
    db.commit()
    db.refresh(ex)

    # Reload with host relation so _serialize_detail can fill it in.
    ex = (
        db.query(Experience)  # type: ignore[assignment]
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == ex.id)
        .first()
    )

    if auto_publishable(verdict):
        # MEH-4150: on the site now; nothing for the admin to approve.
        publish_experience(db, ex, background_tasks, notify_host=False)
        return _serialize_detail(ex)

    # Best-effort admin email. Never blocks the submission — the service
    # fails open on missing RESEND_API_KEY / send errors.
    notify_admin_new_submission(
        title=ex.title,  # type: ignore[arg-type]
        host_name=host.name,  # type: ignore[arg-type]
        city=ex.city,  # type: ignore[arg-type]
        moderation_status=verdict["status"],
        test_cause=host_test_cause(ex.host),  # MEH-2952
    )

    return _serialize_detail(ex)


def _by_arrangement_create(data: ExperienceCreate) -> None:
    """MEH-4019: «בתיאום מראש» has no date field. The API sets the placeholder
    (today, Israel clock), makes it recurring so the feed keeps it, and
    starts it with no dates and no course; the owner opens dates later."""
    if not data.by_arrangement:
        return
    data.event_date = israel_today()
    data.event_time = None
    data.is_recurring = True
    data.sessions = None
    data.course_meetings = None


# MEH-2665: min_participants is a number the host sets, like the count — it
# must not send an approved experience back to moderation.
# MEH-2763: how visitors sign up is bookkeeping too; registration_url is NOT
# here — a new outbound link is content and goes back through moderation.
_NON_CONTENT_FIELDS = frozenset(
    {
        "is_active",
        "participants_count",
        "min_participants",
        "registration_method",
        # MEH-3441: dates are scheduling, like the tally — no re-moderation.
        "sessions",
        # MEH-4019: «בתיאום מראש» is scheduling too.
        "by_arrangement",
    }
)

# What a visitor reads or sees on the page. Only a change in one of these takes
# a page that is up back to the check: with the AI down, adding places or moving
# the date answered 404 to everyone, sign-ups included. The form sends every
# field on each save, so the values are compared, not the keys.
_REVIEWED_FIELDS = (
    "title",
    "description",
    "requirements",
    "included",
    "recurring_schedule",
    "address",
    "registration_url",
    "image_url",
)


def _needs_review(ex: Experience, before: dict[str, Any], fields: set[str]) -> bool:
    """Whether this edit goes back to the check. A page the admin sent back or
    rejected returns to her queue on any content field: a new price can be the
    very fix she asked for. One still waiting is checked again too, so the verdict
    the admin sees is about the text she sees (MEH-4900)."""
    if ex.status in ("approved", "pending"):
        return any(
            (getattr(ex, f) or "") != (before[f] or "") for f in _REVIEWED_FIELDS
        )
    return ex.status in ("changes_requested", "rejected") and bool(fields)


# MEH-2665: the form blocks it first; this is the write-boundary twin.
_MIN_ABOVE_MAX_DETAIL = "המינימום לא יכול להיות גדול מהמקסימום"


def _min_above_max(min_p: int | None, max_p: int | None) -> bool:
    return min_p is not None and max_p is not None and min_p > max_p


def _check_method_edit(db: Session, ex: Experience, payload: dict[str, Any]) -> None:
    """MEH-2763: validate «איך נרשמים?» on an edit — only when the edit
    touches the method or its URL, so a stored pair that no longer holds
    (the business phone changed since) never blocks an unrelated edit.
    Mutates `payload`: an explicit null method means "unchanged"."""
    if "registration_method" in payload and payload["registration_method"] is None:
        payload.pop("registration_method")  # NOT NULL column
    # A form re-sends both fields on every save; a value equal to the stored
    # one is not a change (every legacy experience was backfilled to whatsapp).
    if (
        payload.get("registration_method", ex.registration_method)
        == ex.registration_method
        and payload.get("registration_url", ex.registration_url) == ex.registration_url
    ):
        return
    problem = method_problem(
        payload.get("registration_method") or ex.registration_method,  # type: ignore[arg-type]
        phone=_host_phone(db, ex.host_user_id),  # type: ignore[arg-type]
        registration_url=payload.get("registration_url", ex.registration_url),
    )
    if problem:
        raise HTTPException(status_code=422, detail=problem)


def _sessions_edit(ex: Experience, payload: dict[str, Any]) -> list[Any]:
    """MEH-3441: normalise the dates in `payload` in place (422 on a past new
    date, a duplicate, more than 12) and return the upcoming dates it drops,
    whose sign-ups the caller cancels."""
    recurring = payload.get("is_recurring", ex.is_recurring)
    if not recurring:
        # A one-off workshop has no dates: turning recurring off removes
        # every upcoming one (and cancels its sign-ups), and dates sent
        # with a one-off are dropped.
        if "sessions" in payload or "is_recurring" in payload:
            payload["sessions"] = None
        return sessions_svc.removed(ex.sessions, [])  # type: ignore[arg-type]
    if "sessions" not in payload:
        return []
    new = sessions_svc.normalise(
        payload["sessions"] or [],
        ex.sessions,  # type: ignore[arg-type]
        payload.get("max_participants", ex.max_participants),
    )
    payload["sessions"] = new or None
    return sessions_svc.removed(ex.sessions, new)  # type: ignore[arg-type]


def people_cancelled_by(db: Session, ex: Experience, data: ExperienceUpdate) -> int:
    """How many people this edit cancels by removing their dates, for a caller
    that says so before it saves (the assistant's preview). 0 for an edit the
    save itself refuses."""
    payload = data.model_dump(exclude_unset=True)
    try:
        _by_arrangement_edit(ex, payload)
        return sessions_svc.people_on(db, ex, _sessions_edit(ex, payload))
    except HTTPException:
        return 0


def _course_edit(ex: Experience, payload: dict[str, Any]) -> None:
    """MEH-3898: normalise the course meetings in `payload` in place (422 on
    a past new meeting, a duplicate, fewer than 2 or more than 20, or a
    course that is also recurring), and keep event_date / event_time on the
    first meeting, so sign-ups close when it starts. Mutates `payload`."""
    if "course_meetings" in payload and payload["course_meetings"] is None:
        payload.pop("course_meetings")  # null = unchanged; [] ends the course
    if "course_meetings" in payload:
        payload["course_meetings"] = course_svc.normalise_meetings(
            payload["course_meetings"] or [],
            ex.course_meetings,  # type: ignore[arg-type]
        )
    meetings = payload.get("course_meetings", ex.course_meetings)
    course_svc.refuse_with_recurring(
        bool(meetings), payload.get("is_recurring", ex.is_recurring)
    )
    if not meetings:
        return
    d, t = course_svc.first(meetings)
    stored: tuple[Any, Any] = (ex.event_date, ex.event_time)
    if (d, t) != stored:
        payload["event_date"], payload["event_time"] = d, t
    else:  # unchanged: a date sent with it is ignored, never a "move"
        payload.pop("event_date", None)
        payload.pop("event_time", None)


_NEEDS_A_DATE = "בחרו תאריך עתידי."  # approved (experience_sessions._PAST)


def _by_arrangement_edit(ex: Experience, payload: dict[str, Any]) -> set[str]:
    """MEH-4019: keep «בתיאום מראש» whole on an edit. Mutates `payload` and
    returns the keys it set, which are scheduling, not content (review: a
    one-off switched to «בתיאום מראש» must not go back to moderation).

    While it is on, the workshop is recurring and not a course, and a date
    sent with it is ignored (the stored placeholder stays — a date change
    would send it back to moderation, routers/experiences.py content rule).
    Dates (`sessions`) stay editable: opening one is how interested visitors
    get their email. Turning it off needs a real date or dates in the same
    edit (422), or the placeholder would show as the date. null = unchanged
    (NOT NULL column)."""
    if "by_arrangement" in payload and payload["by_arrangement"] is None:
        payload.pop("by_arrangement")
    if not payload.get("by_arrangement", ex.by_arrangement):
        if ex.by_arrangement and not (
            payload.get("event_date") or payload.get("sessions")
        ):
            raise HTTPException(status_code=422, detail=_NEEDS_A_DATE)
        return set()
    set_here: set[str] = set()
    payload.pop("event_date", None)
    payload.pop("event_time", None)
    if not ex.is_recurring or "is_recurring" in payload:
        payload["is_recurring"] = True
        set_here.add("is_recurring")
    if ex.course_meetings or payload.get("course_meetings"):
        payload["course_meetings"] = []
        set_here.add("course_meetings")
    return set_here


def _refuse_inverted_range(ex: Experience, payload: dict[str, Any]) -> None:
    # Only an edit that touches min or max is checked, so a stored pair that
    # is somehow already inverted never blocks an unrelated edit.
    touches_range = "min_participants" in payload or "max_participants" in payload
    new_min = payload.get("min_participants", ex.min_participants)
    new_max = payload.get("max_participants", ex.max_participants)
    if touches_range and _min_above_max(new_min, new_max):
        raise HTTPException(status_code=422, detail=_MIN_ABOVE_MAX_DETAIL)


def _places_taken(db: Session, ex: Experience, payload: dict[str, Any]) -> int:
    """MEH-4467: the places a lower cap is refused for: the site's sign-ups and
    the owner's off-site number together, per date when there are dates. 0 while
    her list does not show her that number, as on an event (event_writes
    _outside_in_new_cap): the cap then trims it (_clamp_tally). The list shows
    it beside a cap or a minimum above 1 (countMatters, WorkshopDateCounts.jsx)."""
    shown = (
        payload.get("max_participants", ex.max_participants) != ex.max_participants
        and (ex.max_participants is not None or (ex.min_participants or 0) > 1)
        and ex.status == "approved"
        and payload.get("is_active", ex.is_active)
    )
    if not shown:
        return 0
    sessions = payload.get("sessions", ex.sessions)
    recurring = payload.get("is_recurring", ex.is_recurring)
    # A date sent with no number keeps the one it has.
    if recurring and "sessions" in payload:
        sessions = sessions_svc.normalise(sessions or [], ex.sessions, None)  # type: ignore[arg-type]
    dated = sessions_svc.fullest_date(db, ex, payload, sessions)
    if dated is not None:
        method = payload.get("registration_method", ex.registration_method)
        return dated if method == "site_form" else 0
    signed: int = registered_counts(db, experience_ids=[ex.id]).get(ex.id, 0)  # type: ignore[call-overload,list-item]
    return signed + int(payload.get("participants_count", ex.participants_count) or 0)


def _clamp_tally(db: Session, ex: Experience, payload: dict[str, Any]) -> None:
    # MEH-2663: the sign-up tally is a counter, never NULL, and never above
    # the cap — the dashboard clamps, and a direct PUT is clamped the same way.
    if "participants_count" not in payload and "max_participants" not in payload:
        return
    if ex.participants_count is None:
        ex.participants_count = 0
    sessions_svc.trim_outside_to_cap(db, ex)  # MEH-4467


def _moderate_again(ex: Experience) -> bool:
    """Send an edited experience back to moderation. True: the model approved
    the new content of a page that was up, so it goes straight back up."""
    # MEH-4150: only a page that was already up may go straight back up.
    # An admin's «נדרשים שינויים» or rejection is hers to lift, whatever
    # the model says about the new text.
    was_approved = bool(ex.status == "approved")
    ex.status = "pending"  # type: ignore[assignment]
    ex.admin_feedback = None  # type: ignore[assignment]
    ex.rejection_reason = None  # type: ignore[assignment]
    verdict = validate_experience(
        {
            "title": ex.title,
            "description": ex.description,
            "category": ex.category,
            "city": ex.city,
            "location_type": ex.location_type,
            "price_per_person": (
                str(ex.price_per_person) if ex.price_per_person else None
            ),
            "price_on_request": bool(ex.price_on_request),  # MEH-4423
            "max_participants": ex.max_participants,
            "registration_url": ex.registration_url,
            # MEH-4150: free text the page shows, now that a verdict
            # can publish without the admin reading it.
            "requirements": ex.requirements,
            "included": ex.included,
            "recurring_schedule": ex.recurring_schedule,
            "address": ex.address,
        }
    )
    ex.moderation_status = verdict["status"]
    ex.moderation_reason = verdict.get("reason")  # type: ignore[assignment]
    ex.moderation_suggestion = verdict.get("suggestion")  # type: ignore[assignment]
    return was_approved and auto_publishable(verdict)  # MEH-4150


def _cap_returning_to_upcoming(
    db: Session, ex: Experience, payload: dict[str, Any], scheduling: set[str]
) -> None:
    """MEH-4467: an edit that brings a past or a rejected workshop back into the
    upcoming set takes a slot, so it meets the cap of a new one (REUSES: event_writes.py
    _cap_event_returning_to_upcoming)."""

    def counted(day: Any, recurring: Any) -> bool:
        return bool(recurring) or (day is not None and day >= israel_today())

    # A rejected one holds no slot (_enforce_workshop_cap), whatever its date,
    # and takes one only by an edit that sends it back to review (_needs_review).
    rejected = ex.status == "rejected"
    if rejected and not set(payload) - _NON_CONTENT_FIELDS - scheduling:
        return
    holds_slot = not rejected and counted(ex.event_date, ex.is_recurring)
    if holds_slot or not counted(
        payload.get("event_date", ex.event_date),
        payload.get("is_recurring", ex.is_recurring),
    ):
        return
    _enforce_workshop_cap(db, ex.host_user_id)


def _as_it_would_be(
    db: Session, ex: Experience, payload: dict[str, Any]
) -> dict[str, Any]:
    """A dry run's answer: the edited row, unsaved. The caller rolls back."""
    _clamp_tally(db, ex, payload)
    db.flush()
    db.refresh(ex)
    return _serialize_detail(ex)


def update_experience_row(  # noqa: PLR0913 — as submit_experience_for
    db: Session,
    ex: Experience,
    data: ExperienceUpdate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
    dry_run: bool = False,  # as in submit_experience_for
) -> dict[str, Any]:
    """MEH-3873: the ONE update path — the owner's PUT /experiences/{id} and
    the admin's PUT /admin/experiences/{id} both land here. The caller
    has already decided that `actor` may edit it."""

    lock_item(db, ex)
    # MEH-2852: read BEFORE the edit — a content edit resets an approved
    # experience to pending, which takes its public page down.
    was_public = _is_public(ex)
    data = merge_row_edit(  # MEH-3625
        db,
        ex,
        data,
        ExperienceDetailOut,
        linked=EXPERIENCE_LINKED,
        read=_serialize_detail,
    )
    payload = data.model_dump(exclude_unset=True)
    price_on_request.reconcile(payload, "price_per_person", None)  # MEH-4423
    scheduling = _by_arrangement_edit(ex, payload)  # MEH-4019: before the course rule
    _course_edit(ex, payload)  # MEH-3898: before the date rules read it
    # MEH-3224 (D6): same rule as events.update_event.
    at: Any = payload.get("event_time", ex.event_time)
    old_at: Any = ex.event_time
    if payload.get("is_recurring", ex.is_recurring):
        at = old_at = None
    refuse_past_date(
        payload.get("event_date", ex.event_date),
        ex.event_date,  # type: ignore[arg-type]
        at=at,
        old_at=old_at,
    )
    assert_own_new_images(actor, payload.get("image_url"), ex.image_url)  # MEH-3247
    _refuse_inverted_range(ex, payload)
    refuse_too_few_places(  # MEH-2871
        db,
        payload,
        experience_id=ex.id,  # type: ignore[arg-type]
        stored_max=ex.max_participants,
        fullest=_places_taken(db, ex, payload),
    )
    _check_method_edit(db, ex, payload)
    _cap_returning_to_upcoming(db, ex, payload, set(scheduling))
    # MEH-3180: only an edit that MAKES it a paid site sign-up asks.
    capabilities.require_paid_signup(
        db,
        ex.host.producer_id if ex.host else None,
        price=payload.get("price_per_person", ex.price_per_person),
        method=payload.get("registration_method", ex.registration_method),
        running=capabilities.is_running(
            payload.get("is_active", ex.is_active),
            payload.get("event_date", ex.event_date),
        ),
        was_price=ex.price_per_person,
        was_method=ex.registration_method,
        on_request=payload.get("price_on_request", ex.price_on_request),  # MEH-4423
        was_on_request=ex.price_on_request,
        was_running=capabilities.is_running(ex.is_active, ex.event_date),
        date=payload.get("event_date", ex.event_date),
        was_date=ex.event_date,
    )
    gone = _sessions_edit(ex, payload)  # MEH-3441
    sessions_svc.refuse_unasked_cancellations(db, ex, gone, data.cancels_people)
    sessions_svc.refuse_uncounted_tally(ex, payload)  # MEH-4799
    before, old_meetings = item_state(ex), ex.course_meetings  # MEH-3898
    was_recurring, had_dates = bool(ex.is_recurring), sessions_svc.has_sessions(ex)
    old_content = {field: getattr(ex, field) for field in _REVIEWED_FIELDS}
    for field, value in payload.items():
        setattr(ex, field, value)
    if dry_run:  # before anyone is told of anything
        return _as_it_would_be(db, ex, payload)
    # MEH-3441: a removed date's sign-ups are cancelled and mailed.
    cancel_session_signups(db, ex, gone, background_tasks, is_test_item(ex))
    # MEH-3227: cancelled → sign-ups cancelled; moved → registrants told.
    if not after_item_edit(
        db,
        ex,
        before,
        background_tasks,
        is_test_item(ex),
        old_meetings,  # type: ignore[arg-type]
    ):
        # MEH-3898: a later meeting of a course changed → registrants told.
        notify_course_changed(
            db,
            ex,
            old_meetings,  # type: ignore[arg-type]
            background_tasks,
            is_test_item(ex),
        )
    # After the «moved» email: it goes to the sign-ups that have no date yet.
    sessions_svc.adopt_undated(  # MEH-4801
        db,
        ex,
        was_date=before[1],
        was_recurring=was_recurring,
        had_dates=had_dates,
    )

    _clamp_tally(db, ex, payload)

    # MEH-1419: a pure cancel/reactivate toggle (is_active only) must NOT
    # re-trigger moderation or reset the experience to `pending` —
    # cancelling is a reversible host action, not a content edit, so a
    # reactivated approved experience returns to the public feed immediately.
    # This intentionally holds for ALL statuses, not just `approved`: a bare
    # is_active flip on a changes_requested/rejected row has no public effect
    # (those never reach the feed) and still must not re-run Claude. Events
    # have no moderation, so their toggle is a plain PUT (events.py:238); the
    # experience toggle needs this guard because content edits below reset.
    # MEH-2663: participants_count is the host's own sign-up tally (sign-up
    # is on WhatsApp) — bookkeeping like is_active, not content to moderate.
    # MEH-4019: what «בתיאום מראש» set by itself is scheduling too.
    content = set(payload) - _NON_CONTENT_FIELDS - set(scheduling)
    # Any content edit after a negative moderation verdict sends the
    # experience back to `pending` and clears the admin-written feedback so
    # the admin queue shows a fresh card. Claude re-runs on the new content.
    was_up = bool(ex.status == "approved")
    reviewed = _needs_review(ex, old_content, content)
    # MEH-4150: the model approved the new content
    publish_now = reviewed and _moderate_again(ex)

    if publish_now:
        # MEH-4150: the model approved the edit, so it goes straight back on
        # the site (publish_experience pings IndexNow itself). It commits the
        # edit and the approval as one, under the row lock: no other edit can
        # land between them (MEH-4900).
        db.flush()
        publish_experience(db, ex, background_tasks, notify_host=False)
    else:
        # MEH-4019: an open date on a public page emails the interested (once).
        interest_svc.notify_date_opened(db, ex)
        offers = offer_open_places(db, ex)  # MEH-4801: none while in review
        db.commit()
        queue_offers(background_tasks, offers)
        db.refresh(ex)

    ex = cast(  # re-read of the row just committed
        Experience,
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == ex.id)
        .first(),
    )
    if reviewed and was_up and not publish_now:
        # Off the site until the admin approves it, so she has to hear of it.
        notify_admin_edit_waiting(ex.title, test_cause=is_test_item(ex))  # type: ignore[arg-type]
    # MEH-2852: the public page changed (cancel/reactivate, a tally) or went
    # away (content edit → pending). A never-public draft is not announced.
    if not publish_now and (was_public or _is_public(ex)):
        indexnow.schedule(background_tasks, indexnow.experience_urls(ex.id))
    return _serialize_detail(ex)
