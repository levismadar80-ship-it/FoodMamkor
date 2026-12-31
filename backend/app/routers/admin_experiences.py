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

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.auth import require_admin
from app.database import get_db
from app.models import Experience, User
from app.services.booking_cancellations import cancel_item_signups, is_test_item
from app.services.experience_views import _serialize_detail
from app.services.content_publish import (  # MEH-4150
    ping_experience_if_public,
    publish_experience,
)
from app.services.registrations import lock_item, registered_counts
from app.services.signup_closing import tell_page_down  # MEH-4467
from app.schemas.schemas import ExperienceDetailOut, ExperienceModerationAction
from app.services.experience_notifications import (
    host_test_cause,
    notify_host_changes_requested,
    notify_host_rejected,
    notify_host_taken_down,
)
from app.api_errors import (
    api_error_detail,
    refuse_if_decided_since,
    refuse_if_edited_since,
)

router = APIRouter(prefix="/admin/experiences", tags=["admin-experiences"])


_ping_if_public = ping_experience_if_public  # MEH-4150: moved to the service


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
def approve_experience(  # noqa: PLR0913 — all FastAPI-injected
    experience_id: UUID,
    background_tasks: BackgroundTasks,
    # MEH-4467: the status the admin's list showed (app/api_errors.py).
    expected_status: str | None = Query(default=None, max_length=20),
    # MEH-4900: and the `updated_at` of the text it showed.
    seen_updated_at: datetime | None = Query(default=None),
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
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("experience_not_found", "החוויה לא נמצאה"),
        )
    lock_item(db, ex)
    refuse_if_decided_since(ex.status, expected_status)
    refuse_if_edited_since(ex.updated_at, seen_updated_at)

    # MEH-4150: shared with the auto-publish of an AI-approved experience.
    publish_experience(db, ex, background_tasks, notify_host=True)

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
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("admin_feedback_required", "יש לכתוב משוב"),
        )

    ex = (
        db.query(Experience)
        .options(joinedload(Experience.host).joinedload(User.producer))
        .filter(Experience.id == experience_id)
        .first()
    )
    if not ex:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("experience_not_found", "החוויה לא נמצאה"),
        )
    lock_item(db, ex)
    refuse_if_decided_since(ex.status, action.expected_status)
    refuse_if_edited_since(ex.updated_at, action.seen_updated_at)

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
        # MEH-4467: of two rejects at once, only the first tells the guests.
        .with_for_update(of=Experience)
        .first()
    )
    if not ex:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("experience_not_found", "החוויה לא נמצאה"),
        )
    lock_item(db, ex)
    refuse_if_decided_since(ex.status, action.expected_status)
    refuse_if_edited_since(ex.updated_at, action.seen_updated_at)

    was_live = ex.status == "approved"  # MEH-2852
    ex.status = "rejected"  # type: ignore[assignment]
    ex.rejection_reason = action.feedback or ""  # type: ignore[assignment]
    cancelled = cancel_item_signups(
        db, ex, background_tasks, is_test_item(ex), by_the_team=True
    )
    db.commit()
    db.refresh(ex)
    if was_live:  # MEH-2852: the live page just went away
        _ping_if_public(background_tasks, ex)
        tell_page_down(db, ex, background_tasks)  # MEH-4467

    if was_live and ex.host and ex.host.email:
        notify_host_taken_down(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            action.feedback or "",
            signups_cancelled=cancelled > 0,
            test_cause=host_test_cause(ex.host),
        )
    elif ex.host and ex.host.email:
        notify_host_rejected(
            ex.host.email,
            ex.title,  # type: ignore[arg-type]
            action.feedback or "",
            test_cause=host_test_cause(ex.host),  # MEH-2952
        )

    return _serialize_detail(ex)
