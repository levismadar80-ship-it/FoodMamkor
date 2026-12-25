"""
Public + authenticated routes for the experiences (community workshops) feature.

  POST /experiences/validate   — real-time Claude check, signed in, no persistence
  GET  /experiences            — public: only approved + upcoming
  GET  /experiences/count      — public: how many the listing would return
  GET  /experiences/mine       — current user's submissions (any status)
  GET  /experiences/{id}       — detail: approved public; owner+admin see any status
  POST /experiences            — submit → Claude pre-mod → pending (or HTTP 400)
  PUT  /experiences/{id}       — owner-only edit, resets status to pending
  DELETE /experiences/{id}     — owner or admin

See docs/MODERATION.md for the shared moderation pattern. Experiences
differ from home_products in that they ALWAYS require admin approval
after the Claude verdict — the admin_experiences router handles that side.
"""

from typing import Any, cast
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy import func
from sqlalchemy.orm import Query as OrmQuery
from sqlalchemy.orm import joinedload, object_session, Session

from app.limits import enforce_cap
from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_verified_producer,
)
from app.database import get_db
from app.services.producer_images import first_image  # MEH-3894
from app.services.producer_listing import is_business, is_business_row  # MEH-2459
from app.models import Experience, Producer, User
from app.rate_limit import limiter
from app.schemas.schemas import (
    EXPERIENCE_CATEGORIES,
    ExperienceCountOut,
    ExperienceCreate,
    ExperienceDetailOut,
    ExperienceListOut,
    ExperienceUpdate,
    ExperienceValidateRequest,
    ExperienceValidateResult,
)
from app.services import billing_ledger  # MEH-3179
from app.services import capabilities  # MEH-3180
from app.services import price_on_request  # MEH-4423
from app.services import ai_budget  # MEH-4457
from app.services import indexnow  # MEH-2852
from app.services import course_meetings as course_svc  # MEH-3898
from app.services import experience_sessions as sessions_svc  # MEH-3441
from app.services import experience_interest as interest_svc  # MEH-4019
from app.services.booking_cancellations import (  # MEH-3227
    after_item_edit,
    notify_course_changed,
    cancel_item_signups,
    cancel_session_signups,
    is_test_item,
    item_state,
)
from app.services.edit_conflict import EXPERIENCE_LINKED, merge_row_edit  # MEH-3625
from app.services.date_rules import refuse_past_date  # MEH-3224
from app.services.image_ownership import assert_own_new_images  # MEH-3247
from app.services.experience_moderation import validate_experience
from app.services.content_publish import publish_experience  # MEH-4150
from app.services.moderation_common import auto_publishable  # MEH-4150
from app.services.experience_notifications import (
    host_test_cause,
    notify_admin_new_submission,
)
from app.services.registrations import (
    refuse_too_few_places,  # MEH-2871
    method_problem,
    registered_counts,
)
from app.utils.clock import israel_today

router = APIRouter(prefix="/experiences", tags=["experiences"])


# ---------- Serialization ----------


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


def _host_phone(db: Session, user_id: UUID) -> str | None:
    """The business phone a whatsapp / phone sign-up would reach."""
    user = db.get(User, user_id)
    producer = user.producer if user else None
    return producer.phone if producer else None


def _serialize_host(host: User | None) -> dict[str, Any] | None:
    """MEH-2476: the host + her business when that business is public
    (approved, kind='producer' — the same rule as is_business()). A pending
    business's page 404s for everyone else, so no link is built to it."""
    if host is None:
        return None
    out = {"id": host.id, "name": host.name}
    producer = host.producer
    if is_business_row(producer):  # MEH-2952: test rows too
        out.update(
            producer_id=producer.id,
            producer_slug=producer.slug,
            producer_name=producer.name,
            producer_phone=producer.phone,
        )
    return out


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
        "lat": ex.lat,
        "lng": ex.lng,
        "is_active": bool(ex.is_active),  # MEH-1419
        "moderation_status": ex.moderation_status,
        "moderation_reason": ex.moderation_reason,
        "moderation_suggestion": ex.moderation_suggestion,
        "admin_feedback": ex.admin_feedback,
        "rejection_reason": ex.rejection_reason,
    }


# ---------- Real-time validate (signed in, no persistence) ----------


# MEH-4457: this route's share of the daily "fast" ceiling (3,000).
VALIDATE_DAILY_SHARE = 500


@router.post("/validate", response_model=ExperienceValidateResult)
@limiter.limit("30/hour")
def validate_endpoint(
    request: Request,  # required by slowapi per app/rate_limit.py
    data: ExperienceValidateRequest,
    _user: User = Depends(get_current_user),
) -> ExperienceValidateResult:
    """
    Hot-path moderation check used by the submission form while the
    user is still typing. No DB write. Signed-in only (MEH-4467): the form is
    in the dashboard and in the admin, and an open route let a robot spend
    the AI budget. Rate-limited to 30/hour per IP.
    """
    # MEH-4457: every call also spends the site-wide daily "fast" AI ceiling.
    # This is not a save, so the save moderation's exemption (MEH-3498) does
    # not cover it. Its own share is checked first, so a flood stops at
    # VALIDATE_DAILY_SHARE and leaves the rest of the tier to the chat and
    # the owner tools. Over either, the form gets no hint, the same answer as
    # a missing API key; the save still runs its own moderation and an admin
    # reviews every experience.
    if not ai_budget.allow_share(
        "experiences_validate", VALIDATE_DAILY_SHARE
    ) or not ai_budget.allow("fast"):
        return ExperienceValidateResult(status="APPROVED")
    result = validate_experience(data.model_dump(mode="json"))
    return ExperienceValidateResult(**result)


# ---------- Public visibility gate (MEH-1749) ----------


def _publicly_visible_query(db: Session) -> OrmQuery[Experience]:
    """The ONE definition of "this experience is public". Both public read
    paths build on it — the listing below and the detail route's stranger
    branch.

    Two conditions, and the second is what MEH-1749 added:

    1. ``Experience.status == "approved"`` — admin moderation passed.
    2. **The host's business is approved.** LOCK (בעלי עסק מורשים בלבד):
       content reaches the public only from an approved business. Experiences
       were the only surface without this — events (``events.py:167``),
       recipes (``producer_recipes.py:335-345``) were already gated; group
       buys gained the same gate later (``group_buys._public_group_buys``,
       MEH-2484 — before it, only creation required an approved business).

    The walk is two hops because an Experience is keyed on a **User**, not a
    Producer: ``Experience.host_user_id`` (``models.py:1051``) →
    ``User.producer`` (``models.py:451``) → ``Producer.status``. Both joins are
    INNER, so a host with no business at all (``producer_id IS NULL``) is
    excluded by the join itself rather than by a second condition.

    DO NOT re-express this predicate inline in a route — MEH-1740 is the
    precedent: the click route grew its own copy of the BOLA gate, the copy
    drifted, and the surface leaked. One definition, two callers.

    Deliberately NOT included here, because both are route-specific and
    predate this gate:
      * ``event_date >= today`` — the listing hides past experiences (a
        recurring one stays listed, MEH-3250); the detail route still serves
        them by direct link.
      * ``is_active`` — MEH-1419 drops host-cancelled ones from the feed only.
    """
    return (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .join(User, Experience.host_user_id == User.id)
        .join(Producer, User.producer_id == Producer.id)
        .filter(
            Experience.status == "approved",
            is_business(),  # MEH-2459
        )
    )


def _public_listing_query(db: Session) -> OrmQuery[Experience]:
    """``_publicly_visible_query`` plus the two filters that define the public
    FEED specifically, as opposed to a directly-linked detail page.

    MEH-1918 extracted this. The two filters below used to sit inline in
    ``list_experiences``, which was fine while the listing was their only
    caller; the nav-visibility count is a second caller, and a count that
    disagrees with the list it advertises is worse than no count at all — the
    nav would promise a page that renders empty.

    Same reasoning, one level down, as the ``DO NOT re-express this predicate
    inline`` note on ``_publicly_visible_query`` above (MEH-1740): one
    definition, two callers.
    """
    return _publicly_visible_query(db).filter(
        # MEH-1883: Israel calendar day — same reasoning as events.py. A UTC
        # "today" drops an experience from the public feed at 21:00 the
        # evening before it happens.
        # MEH-3219 B12: a recurring experience's event_date is its FIRST
        # occasion, so it stays listed after it — the same rule the host cap
        # below (create) already applies.
        (Experience.event_date >= israel_today()) | Experience.is_recurring.is_(True),
        # MEH-1419: a host-cancelled experience drops from the public feed
        # (mirrors events.py:73). It stays visible on GET /experiences/mine.
        Experience.is_active.is_(True),
    )


def _is_public(ex: Experience) -> bool:
    """MEH-2852: ``_publicly_visible_query`` as a predicate on one loaded row —
    the detail page a search engine indexes. ``is_active`` and the date are
    listing-only filters (see that docstring), so they are not part of it."""
    host = ex.host
    return ex.status == "approved" and indexnow.is_public_business(  # type: ignore[return-value]
        host.producer if host else None
    )


# ---------- Public listing ----------


@router.get("", response_model=list[ExperienceListOut])
@limiter.limit("120/minute")
def list_experiences(
    request: Request,
    # MEH-2847: several categories → OR. Repeated ?category=A&category=B, the
    # format /producers uses (MEH-1465); one value is a one-item list, so an
    # old single-value link behaves as before.
    category: list[str] | None = Query(None),
    city: str | None = None,
    # MEH-2602: the business page lists that business's own experiences.
    producer_id: UUID | None = None,
    db: Session = Depends(get_db),
) -> list[ExperienceListOut] | list[dict[str, Any]]:
    """Only approved + upcoming (event_date >= today, or recurring —
    MEH-3250), and only from an approved business (MEH-1749). Past one-off
    experiences drop out of the public feed automatically."""
    q = _public_listing_query(db)
    if producer_id:
        q = q.filter(Producer.id == producer_id)
    # Blank values are dropped, so a bare ?category= still means "no filter".
    # Each value is checked against EXPERIENCE_CATEGORIES and kept once, which
    # also caps the IN list (MEH-2847). An unknown value is not refused — it
    # matches nothing, as before (an empty IN matches no row).
    given = [c for c in category or [] if c]
    if given:
        known = [c for c in dict.fromkeys(given) if c in EXPERIENCE_CATEGORIES]
        q = q.filter(Experience.category.in_(known))
    if city:
        q = q.filter(func.lower(Experience.city) == city.lower())
    # MEH-4019: «בתיאום מראש» after the dated ones (its date is a placeholder).
    # Keep identical ordering for the server's first paint and client refresh,
    # even when two experiences share the same date or time.
    rows = q.order_by(
        Experience.by_arrangement.asc(),
        Experience.event_date.asc(),
        Experience.event_time.asc().nulls_last(),
        Experience.id.asc(),
    ).all()
    counts = registered_counts(db, experience_ids=[ex.id for ex in rows])  # type: ignore[misc]
    return [_serialize_list(ex, counts.get(ex.id, 0)) for ex in rows]  # type: ignore[call-overload]


# ---------- Public count (MEH-1918) ----------


# DO NOT move this below the `/{experience_id}` route — FastAPI matches in
# declaration order, so a later `/count` would be swallowed by the catch-all
# and arrive as an experience_id of "count", which then fails UUID parsing.
@router.get("/count", response_model=ExperienceCountOut)
# 120/minute, the budget of the other nav-gate reads (/events/upcoming,
# /group-buys). The nav reads this on every page load, and the whole E2E
# suite runs from one IP: at 60/minute it answered hundreds of 429s in one
# shard (#5363, shard 3). It returns a number only.
@limiter.limit("120/minute")
def count_experiences(
    request: Request, db: Session = Depends(get_db)
) -> ExperienceCountOut:
    """How many experiences the public feed would show right now.

    Exists so the nav can gate the "חוויות" link on real supply instead of
    linking to a page that may be empty. Public, unauthenticated, and it
    returns a number only — no titles, no ids, nothing that could leak a
    non-public row.

    It counts through ``_public_listing_query``, the SAME query
    ``list_experiences`` returns rows from, so the two can never disagree. A
    ``COUNT`` at the database, not ``len()`` over fetched rows: the caller
    wants a number and the rows would be discarded.
    """
    return ExperienceCountOut(count=_public_listing_query(db).count())


# ---------- Owner's submissions ----------


@router.get("/mine", response_model=list[ExperienceDetailOut])
def list_my_experiences(
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    rows = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.host_user_id == user.id)
        .order_by(Experience.created_at.desc())
        .all()
    )
    # Owner sees the full detail shape for their own submissions.
    counts = registered_counts(db, experience_ids=[ex.id for ex in rows])  # type: ignore[misc]
    return [_serialize_detail(ex, counts.get(ex.id, 0)) for ex in rows]  # type: ignore[call-overload]


# ---------- Detail ----------


@router.get("/{experience_id}", response_model=ExperienceDetailOut)
@limiter.limit("120/minute")
def get_experience(
    request: Request,
    experience_id: UUID,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> ExperienceDetailOut | dict[str, Any]:
    ex = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == experience_id)
        .first()
    )
    if not ex:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")

    is_owner = user and user.id == ex.host_user_id
    is_admin = user and user.role == "admin"

    # Non-approved experiences are invisible to strangers — use 404, not
    # 403, so we don't leak existence of pending submissions.
    #
    # MEH-1749: the same 404 now also covers "the host's business is not
    # approved". The check reuses _publicly_visible_query rather than
    # re-testing ex.host.producer inline, so there is exactly one definition
    # of public visibility (see that helper on why — MEH-1740).
    #
    # This closes the SEO/metadata path too, without a frontend change:
    # experiences/[id]/page.js:14 server-fetches THIS endpoint inside
    # generateMetadata with no auth, and already falls back on a non-ok
    # response — so gating here keeps a pending business's title out of <head>.
    if not (is_owner or is_admin):
        visible = (
            _publicly_visible_query(db).filter(Experience.id == experience_id).first()
        )
        if visible is None:
            raise HTTPException(status_code=404, detail="החוויה לא נמצאה")

    payload = _serialize_detail(ex)

    # Privacy: strangers (on an approved experience) don't see the
    # full street address or the moderation context. Only show those
    # to owner/admin.
    if not (is_owner or is_admin):
        payload["address"] = None
        payload["moderation_status"] = None
        payload["moderation_reason"] = None
        payload["moderation_suggestion"] = None
        payload["admin_feedback"] = None
        payload["rejection_reason"] = None
        # MEH-3447: how many people each date holds is the owner's to see.
        payload["sessions"] = _sessions_out(ex)
        # MEH-1417: for a HOME experience the address is a host's
        # residence, so the coords must go too — MEH-1404's MiniMap
        # draws a precise pin from lat/lng and would otherwise leak
        # the exact location the address-hiding above protects.
        # `public` venues keep their pin (the location is the point).
        if ex.location_type == "home":
            payload["lat"] = None
            payload["lng"] = None
    return payload


# ---------- Create ----------


@router.post("", response_model=ExperienceDetailOut, status_code=201)
@limiter.limit("10/hour")
def submit_experience(
    request: Request,  # required by slowapi
    data: ExperienceCreate,
    background_tasks: BackgroundTasks,  # MEH-4150: auto-publish pings IndexNow
    # MEH-2246: producer role + verified email, the same gate as POST /events
    # (events.py). Since MEH-1749 only an approved business's experience ever
    # reaches the public read paths, so a consumer submission could only ever
    # sit in the admin queue — the gate moves to the write side to match.
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> ExperienceDetailOut | dict[str, Any]:
    return submit_experience_for(
        db, user, data, actor=user, background_tasks=background_tasks
    )


def submit_experience_for(
    db: Session,
    host: User,
    data: ExperienceCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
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

    verdict = validate_experience(data.model_dump(mode="json"))
    if verdict["status"] == "REJECTED":
        raise HTTPException(
            status_code=400,
            detail={
                "error": "experience_rejected",
                "reason": verdict.get("reason") or "התוכן לא מתאים לפלטפורמה",
            },
        )

    # MEH-3022: cap on upcoming (or recurring) experiences this host holds;
    # rejected ones never reach the page and do not count.
    enforce_cap(
        db.query(Experience)
        .filter(
            Experience.host_user_id == host.id,
            Experience.status != "rejected",
            (Experience.event_date >= israel_today())
            | Experience.is_recurring.is_(True),
        )
        .count(),
        "experiences",
    )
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


# ---------- Update ----------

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


def _experience_for_edit(
    db: Session, experience_id: UUID, data: ExperienceUpdate
) -> Experience | None:
    """MEH-3441: an edit of the dates locks the row, as the sign-up path does
    before it counts a date (registrations.py::_experience_for_signup), so a
    sign-up cannot land on a date this edit is removing."""
    query = db.query(Experience).filter(Experience.id == experience_id)
    # MEH-4019: by_arrangement too — the date-opened email reads the
    # interested rows a concurrent sign-up could be adding.
    if {"sessions", "is_recurring", "by_arrangement"} & data.model_fields_set:
        query = query.with_for_update()
    return query.first()


@router.put("/{experience_id}", response_model=ExperienceDetailOut)
@limiter.limit("60/hour")  # MEH-3022
def update_experience(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3022 added the slowapi request
    request: Request,  # required by slowapi (MEH-3022)
    experience_id: UUID,
    data: ExperienceUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ExperienceDetailOut | dict[str, Any]:
    ex = _experience_for_edit(db, experience_id, data)
    if not ex:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    if ex.host_user_id != user.id:
        # MEH-1001: 404 (not 403) on cross-owner access so a stranger can't
        # confirm another host's experience exists. Stays owner-only.
        # REUSES events.py update_event (producer_recipes.py:203-206).
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    return update_experience_row(
        db, ex, data, actor=user, background_tasks=background_tasks
    )


def _refuse_inverted_range(ex: Experience, payload: dict[str, Any]) -> None:
    # Only an edit that touches min or max is checked, so a stored pair that
    # is somehow already inverted never blocks an unrelated edit.
    touches_range = "min_participants" in payload or "max_participants" in payload
    new_min = payload.get("min_participants", ex.min_participants)
    new_max = payload.get("max_participants", ex.max_participants)
    if touches_range and _min_above_max(new_min, new_max):
        raise HTTPException(status_code=422, detail=_MIN_ABOVE_MAX_DETAIL)


def _clamp_tally(ex: Experience, payload: dict[str, Any]) -> None:
    # MEH-2663: the sign-up tally is a counter, never NULL, and never above
    # the cap — the dashboard clamps, and a direct PUT is clamped the same way.
    if "participants_count" not in payload and "max_participants" not in payload:
        return
    if ex.participants_count is None:
        ex.participants_count = 0
    if ex.max_participants is not None and ex.participants_count > ex.max_participants:
        ex.participants_count = ex.max_participants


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
            "recurring_schedule": ex.recurring_schedule,
            "address": ex.address,
        }
    )
    ex.moderation_status = verdict["status"]
    ex.moderation_reason = verdict.get("reason")  # type: ignore[assignment]
    ex.moderation_suggestion = verdict.get("suggestion")  # type: ignore[assignment]
    return was_approved and auto_publishable(verdict)  # MEH-4150


def update_experience_row(
    db: Session,
    ex: Experience,
    data: ExperienceUpdate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """MEH-3873: the ONE update path — the owner's PUT /experiences/{id} and
    the admin's PUT /admin/experiences/{id} both land here. `ex` must have
    been read with `_experience_for_edit` (the row lock). The caller has
    already decided that `actor` may edit it."""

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
    at, old_at = payload.get("event_time", ex.event_time), ex.event_time
    if payload.get("is_recurring", ex.is_recurring):
        at = old_at = None
    refuse_past_date(
        payload.get("event_date", ex.event_date),
        ex.event_date,  # type: ignore[arg-type]
        at=at,
        old_at=old_at,  # type: ignore[arg-type]
    )
    assert_own_new_images(actor, payload.get("image_url"), ex.image_url)  # MEH-3247
    _refuse_inverted_range(ex, payload)
    refuse_too_few_places(  # MEH-2871
        db,
        payload,
        experience_id=ex.id,  # type: ignore[arg-type]
        stored_max=ex.max_participants,
    )
    _check_method_edit(db, ex, payload)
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
    sessions_svc.refuse_uncounted_tally(ex, payload)  # MEH-4799
    before = item_state(ex)
    old_meetings = ex.course_meetings  # MEH-3898
    for field, value in payload.items():
        setattr(ex, field, value)
    # MEH-3441: a removed date's sign-ups are cancelled and mailed.
    cancel_session_signups(db, ex, gone, background_tasks, is_test_item(ex))
    # MEH-3227: cancelled → sign-ups cancelled; moved → registrants told.
    if not after_item_edit(db, ex, before, background_tasks, is_test_item(ex)):
        # MEH-3898: a later meeting of a course changed → registrants told.
        notify_course_changed(
            db,
            ex,
            old_meetings,  # type: ignore[arg-type]
            background_tasks,
            is_test_item(ex),
        )

    _clamp_tally(ex, payload)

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
    content_changed = any(
        field not in _NON_CONTENT_FIELDS and field not in scheduling
        for field in payload
    )
    # Any content edit after a negative moderation verdict sends the
    # experience back to `pending` and clears the admin-written feedback so
    # the admin queue shows a fresh card. Claude re-runs on the new content.
    publish_now = (  # MEH-4150: the model approved the new content
        content_changed
        and ex.status in ("changes_requested", "rejected", "approved")
        and _moderate_again(ex)
    )

    # MEH-4019: an open date on a public page emails the interested (once).
    interest_svc.notify_date_opened(db, ex)
    db.commit()
    db.refresh(ex)

    ex = cast(  # re-read of the row just committed
        Experience,
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == ex.id)
        .first(),
    )
    if publish_now:
        # MEH-4150: the model approved the edit — straight back on the site
        # (publish_experience pings IndexNow itself).
        publish_experience(db, ex, background_tasks, notify_host=False)
    # MEH-2852: the public page changed (cancel/reactivate, a tally) or went
    # away (content edit → pending). A never-public draft is not announced.
    elif was_public or _is_public(ex):
        indexnow.schedule(background_tasks, indexnow.experience_urls(ex.id))
    return _serialize_detail(ex)


# ---------- Delete ----------


@router.delete("/{experience_id}", response_model=None)
@limiter.limit("60/hour")  # MEH-3022
def delete_experience(
    request: Request,  # required by slowapi (MEH-3022)
    experience_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    ex = db.query(Experience).filter(Experience.id == experience_id).first()
    if not ex:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    is_owner = ex.host_user_id == user.id
    is_admin = getattr(user, "role", None) == "admin"
    # MEH-1001: a stranger (non-owner, non-admin) gets 404 (not 403) so the
    # experience's existence isn't leaked. Admin-override preserved above.
    if not (is_owner or is_admin):
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")
    # MEH-2852: only a page that was public has anything to take down.
    removed_urls = indexnow.experience_urls(ex.id) if _is_public(ex) else []
    # MEH-3227: registrants are told before the cascade removes their rows.
    cancel_item_signups(db, ex, background_tasks, is_test_item(ex))
    # MEH-3179: sign-ups for an upcoming experience that is deleted never happen.
    billing_ledger.void_item_registrations(db, ex, kind="experience_registration")
    db.delete(ex)
    db.commit()
    indexnow.schedule(background_tasks, removed_urls)
    return {"detail": "Experience deleted"}
