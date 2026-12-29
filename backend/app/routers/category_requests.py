"""MEH-141: Category request flow — public submit + admin review."""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.auth import get_current_user_optional, require_admin
from app.database import get_db
from app.models.models import CategoryRequest, Producer, User
from app.rate_limit import limiter
from app.schemas.schemas import (
    CategoryRequestCreate,
    CategoryRequestOut,
    CategoryRequestUpdate,
)
from app.services import change_notices
from app.services.human_check import require_human  # MEH-4467
from app.services.auth_notifications import notify_admin_new_category_request
from app.utils.clock import utc_now

router = APIRouter(tags=["category-requests"])


@router.post("/category-requests", response_model=CategoryRequestOut, status_code=201)
@limiter.limit("5/hour")
def submit_category_request(
    request: Request,
    body: CategoryRequestCreate,
    background_tasks: BackgroundTasks,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> CategoryRequestOut | CategoryRequest:
    require_human(request, "category_request")
    # MEH-386 (BOLA): producer_id from the body cannot be trusted when the
    # caller is anonymous — anyone could claim to represent any producer.
    # Use the caller's own producer_id from the JWT when authenticated;
    # strip it entirely for anonymous submissions so the admin queue shows
    # the true source.
    if user is not None:
        verified_producer_id = getattr(user, "producer_id", None)
    else:
        verified_producer_id = None

    row = CategoryRequest(
        requested_name=body.requested_name.strip(),
        examples=body.examples.strip() if body.examples else None,
        producer_id=verified_producer_id,
    )
    db.add(row)
    db.commit()
    db.refresh(row)

    # MEH-1063: ping admin that the category-request queue grew. Mirrors
    # MEH-1000 (producer_recipes.py:159-165). Capture primitives NOW —
    # expire_on_commit + session close would break lazy access inside the
    # background task. Anonymous submissions pass producer_name=None.
    producer_name = (
        db.query(Producer.name).filter(Producer.id == verified_producer_id).scalar()
        if verified_producer_id
        else None
    )
    # MEH-2952: caused by the caller's business (or account) — a test row
    # sends nothing. Anonymous submissions are neither, so False.
    test_cause = bool(user is not None and getattr(user, "is_test", False)) or bool(
        verified_producer_id
        and db.query(Producer.is_test)
        .filter(Producer.id == verified_producer_id)
        .scalar()
    )
    background_tasks.add_task(
        notify_admin_new_category_request,
        row.requested_name,  # type: ignore[arg-type]
        producer_name,
        test_cause=test_cause,
    )
    return row


@router.get("/admin/category-requests", response_model=None)
@limiter.limit("120/minute")
def list_category_requests(
    request: Request,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> dict[str, Any] | list[dict[str, Any]]:
    rows = db.query(CategoryRequest).order_by(CategoryRequest.created_at.desc()).all()
    # MEH-3816: the business's name next to its id, one query for the list.
    producer_ids = {r.producer_id for r in rows if r.producer_id}
    names: dict[Any, str] = {}
    if producer_ids:
        found = (
            db.query(Producer.id, Producer.name)
            .filter(Producer.id.in_(producer_ids))
            .all()
        )
        names = {pid: name for pid, name in found}
    # Group by normalised requested_name (case-insensitive, trimmed).
    grouped: dict[str, dict[str, Any]] = {}
    for r in rows:
        key = r.requested_name.strip().lower()
        if key not in grouped:
            grouped[key] = {
                "requested_name": r.requested_name,
                "count": 0,
                "examples": [],
                "requests": [],
            }
        grouped[key]["count"] += 1
        if r.examples and r.examples not in grouped[key]["examples"]:
            grouped[key]["examples"].append(r.examples)
        grouped[key]["requests"].append(
            {
                "id": str(r.id),
                "producer_id": str(r.producer_id) if r.producer_id else None,
                "producer_name": names.get(r.producer_id),
                "status": r.status,
                "admin_notes": r.admin_notes,
                "created_at": r.created_at.isoformat(),
                "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
            }
        )
    return sorted(grouped.values(), key=lambda g: g["count"], reverse=True)


@router.patch(
    "/admin/category-requests/{request_id}", response_model=CategoryRequestOut
)
@limiter.limit("60/minute")
def review_category_request(
    request: Request,
    request_id: UUID,
    body: CategoryRequestUpdate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    _: User = Depends(require_admin),
) -> CategoryRequestOut | CategoryRequest:
    # Locked: two presses at once are one answer, and one email.
    row = db.get(CategoryRequest, request_id, with_for_update=True)
    if not row:
        raise HTTPException(status_code=404, detail="בקשה לא נמצאה")
    before = str(row.status)
    row.status = body.status  # type: ignore[assignment]
    # Only overwrite notes when the caller explicitly provides them.
    if body.admin_notes is not None:
        row.admin_notes = body.admin_notes  # type: ignore[assignment]
    row.reviewed_at = utc_now()  # type: ignore[assignment]
    db.commit()
    db.refresh(row)
    change_notices.category_answered(db, background_tasks, row, before)
    return row
