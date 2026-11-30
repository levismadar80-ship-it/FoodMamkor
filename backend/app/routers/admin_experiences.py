"""
Admin moderation routes for experiences (community workshops).

  GET  /admin/experiences                          — list by status
  POST /admin/experiences/{id}/approve             — publish
  POST /admin/experiences/{id}/request-changes     — send back to host with feedback
  POST /admin/experiences/{id}/reject              — reject with reason

Every state-changing action sends a best-effort email to the host
(see app/services/experience_notifications.py). Emails are fail-open:
if RESEND_API_KEY isn't configured the log line is still written but the router
always returns 200 so the admin UI can move on.
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.auth import require_admin
from app.database import get_db
from app.models import Experience, Producer, User
from app.routers.experiences import _serialize_detail
from app.services import indexnow  # MEH-2852
from app.services import experience_interest as interest_svc  # MEH-4019
from app.services.registrations import registered_counts
from app.schemas.schemas import ExperienceDetailOut, ExperienceModerationAction
from app.services.experience_notifications import (
    host_test_cause,
    notify_host_approved,
    notify_host_changes_requested,
    notify_host_rejected,
)

router = APIRouter(prefix="/admin/experiences", tags=["admin-experiences"])


def _host_business(ex: Experience) -> Producer | None:
    """MEH-2852: the business behind the host — public only when approved
    (experiences._publicly_visible_query)."""
    return ex.host.producer if ex.host else None


def _ping_if_public(background_tasks: BackgroundTasks, ex: Experience) -> None:
    if indexnow.is_public_business(_host_business(ex)):
        indexnow.schedule(background_tasks, indexnow.experience_urls(ex.id))


# ---------- List ----------


@router.get("", response_model=list[ExperienceDetailOut])
def admin_list_experiences(
    status: str | None = Query(
        None,
        pattern="^(pending|approved|rejected|changes_requested|all)$",
    ),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    q = db.query(Experience).options(
        joinedload(Experience.host).joinedload(User.producer)
    )
    if status and status != "all":
        q = q.filter(Experience.status == status)
    rows = q.order_by(Experience.created_at.desc()).all()
    counts = registered_counts(db, experience_ids=[ex.id for ex in rows])  # type: ignore[misc]
    return [_serialize_detail(ex, counts.get(ex.id, 0)) for ex in rows]  # type: ignore[call-overload]


# ---------- Approve ----------


@router.post("/{experience_id}/approve", response_model=ExperienceDetailOut)
def approve_experience(
    experience_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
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

    ex.status = "approved"  # type: ignore[assignment]
    ex.admin_feedback = None  # type: ignore[assignment]
    ex.rejection_reason = None  # type: ignore[assignment]
    # MEH-4019: a date opened while it waited for approval reaches the
    # interested visitors now that the page is up (once each).
    interest_svc.notify_date_opened(db, ex)
    db.commit()
    db.refresh(ex)
    _ping_if_public(background_tasks, ex)  # MEH-2852: the page appeared

    if ex.host and ex.host.email:
        notify_host_approved(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            str(ex.id),
            test_cause=host_test_cause(ex.host),  # MEH-2952
        )

    return _serialize_detail(ex)


# ---------- Request changes ----------


@router.post(
    "/{experience_id}/request-changes",
    response_model=ExperienceDetailOut,
)
def request_changes(
    experience_id: UUID,
    action: ExperienceModerationAction,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ExperienceDetailOut | dict[str, Any]:
    if not action.feedback:
        raise HTTPException(status_code=400, detail="יש לכתוב משוב")

    ex = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == experience_id)
        .first()
    )
    if not ex:
        raise HTTPException(status_code=404, detail="החוויה לא נמצאה")

    was_live = ex.status == "approved"  # MEH-2852
    ex.status = "changes_requested"  # type: ignore[assignment]
    ex.admin_feedback = action.feedback  # type: ignore[assignment]
    db.commit()
    db.refresh(ex)
    if was_live:  # MEH-2852: the live page just went away
        _ping_if_public(background_tasks, ex)

    if ex.host and ex.host.email:
        notify_host_changes_requested(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            str(ex.id),
            action.feedback,
            test_cause=host_test_cause(ex.host),  # MEH-2952
        )

    return _serialize_detail(ex)


# ---------- Reject ----------


@router.post("/{experience_id}/reject", response_model=ExperienceDetailOut)
def reject_experience(
    experience_id: UUID,
    action: ExperienceModerationAction,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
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

    was_live = ex.status == "approved"  # MEH-2852
    ex.status = "rejected"  # type: ignore[assignment]
    ex.rejection_reason = action.feedback or ""  # type: ignore[assignment]
    db.commit()
    db.refresh(ex)
    if was_live:  # MEH-2852: the live page just went away
        _ping_if_public(background_tasks, ex)

    if ex.host and ex.host.email:
        notify_host_rejected(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            action.feedback or "",
            test_cause=host_test_cause(ex.host),  # MEH-2952
        )

    return _serialize_detail(ex)
