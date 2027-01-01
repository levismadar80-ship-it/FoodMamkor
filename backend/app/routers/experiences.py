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

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy.orm import joinedload, Session

from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_verified_producer,
)
from app.database import get_db
from app.services.listing_delivery_filters import _city_matches  # MEH-2602
from app.services.offer_supply import (
    listed_experiences_query,
    visible_experiences_query,
)
from app.models import Experience, Producer, User
from app.rate_limit import limiter, public_read_key
from app.schemas.schemas import (
    EXPERIENCE_CATEGORIES,
    ExperienceCountOut,
    ExperienceCreate,
    ExperienceDetailOut,
    ExperienceListOut,
    ExperienceMineOut,
    ExperienceUpdate,
    ExperienceValidateRequest,
    ExperienceValidateResult,
)
from app.services import billing_ledger  # MEH-3179
from app.services import create_once
from app.services import ai_budget  # MEH-4457
from app.services import indexnow  # MEH-2852
from app.services.booking_cancellations import (  # MEH-3227
    cancel_item_signups,
    is_test_item,
)
from app.services.registration_waitlist import paid_stopped  # MEH-3180
from app.services.experience_moderation import validate_experience
from app.services.registrations import (
    lock_item,
    owner_signup_rows,
    registered_counts,
)
from app.services.experience_views import (
    _sessions_out,
    _serialize_list,
    _serialize_detail,
)
from app.services.experience_writes import (
    LIVE_WORKSHOP,
    _is_public,
    submit_experience_for,
    update_experience_row,
)

router = APIRouter(prefix="/experiences", tags=["experiences"])


# ---------- Serialization ----------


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


# ---------- Public listing ----------


@router.get("", response_model=list[ExperienceListOut])
@limiter.limit("120/minute", key_func=public_read_key)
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
    q = listed_experiences_query(db)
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
        q = q.filter(_city_matches(Experience.city, city))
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
@limiter.limit("120/minute", key_func=public_read_key)
def count_experiences(
    request: Request, db: Session = Depends(get_db)
) -> ExperienceCountOut:
    """How many experiences the public feed would show right now.

    Exists so the nav can gate the "חוויות" link on real supply instead of
    linking to a page that may be empty. Public, unauthenticated, and it
    returns a number only — no titles, no ids, nothing that could leak a
    non-public row.

    It counts through ``listed_experiences_query``, the SAME query
    ``list_experiences`` returns rows from, so the two can never disagree. A
    ``COUNT`` at the database, not ``len()`` over fetched rows: the caller
    wants a number and the rows would be discarded.
    """
    return ExperienceCountOut(count=listed_experiences_query(db).count())


# ---------- Owner's submissions ----------


@router.get("/mine", response_model=list[ExperienceMineOut])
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
    signups = owner_signup_rows(db, experience_ids=[ex.id for ex in rows])  # type: ignore[misc]
    return [
        {**_serialize_detail(ex, counts.get(ex.id, 0)), **signups.get(ex.id, {})}  # type: ignore[call-overload]
        for ex in rows
    ]


# ---------- Detail ----------


@router.get("/{experience_id}", response_model=ExperienceDetailOut)
@limiter.limit("120/minute", key_func=public_read_key)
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
    # approved". The check reuses visible_experiences_query rather than
    # re-testing ex.host.producer inline, so there is exactly one definition
    # of public visibility (see that helper on why — MEH-1740).
    #
    # This closes the SEO/metadata path too, without a frontend change:
    # experiences/[id]/page.js:14 server-fetches THIS endpoint inside
    # generateMetadata with no auth, and already falls back on a non-ok
    # response — so gating here keeps a pending business's title out of <head>.
    if not (is_owner or is_admin):
        visible = (
            visible_experiences_query(db).filter(Experience.id == experience_id).first()
        )
        if visible is None:
            raise HTTPException(status_code=404, detail="החוויה לא נמצאה")

    payload = _serialize_detail(ex)
    payload["signup_closed"] = paid_stopped(db, ex)  # MEH-3180

    # MEH-4316: the owner's preview of a workshop whose business is not approved
    # yet needs the phone behind the sign-up button. No id or slug: that page 404s.
    if (is_owner or is_admin) and payload["host"] and ex.host.producer:
        payload["host"].setdefault("producer_phone", ex.host.producer.phone)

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
    once = create_once.look(request, db, Experience, user.id, *LIVE_WORKSHOP)
    if once.saved is not None:
        return _serialize_detail(once.saved)
    with once.naming(db):
        return submit_experience_for(
            db, user, data, actor=user, background_tasks=background_tasks
        )


# ---------- Update ----------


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
    ex = db.query(Experience).filter(Experience.id == experience_id).first()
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
    lock_item(db, ex)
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
