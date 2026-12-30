"""
Module:   admin_recipes
Purpose:  Admin moderation queue + three terminal actions for producer
          recipes (MEH-589 chunk 2/4).
Touches:  producer_recipes table (writes moderation_status, published,
          moderation_notes); favorite_alerts fan-out via fire_alerts
          (MEH-1361 — approve is the single code path that flips a
          recipe publicly visible, so the new_recipe alert fires here).
          MEH-2602: each moderation outcome mails the owner
          (services/content_notifications.py).
Does NOT: handle producer-self CRUD — see producer_recipes.py. Does
          not run Claude pre-check — that fires on submit/update in
          producer_recipes.py. Does not notify the ADMIN — that is
          notify_admin_new_recipe on submit (producer_recipes.py).
Related:  app/routers/admin_experiences.py:1-148 (canonical analog);
          app/routers/producer_recipes.py (sibling);
          app/routers/alerts.py fire_alerts (fan-out + MEH-1338 cap).
History:  MEH-589 (creation); MEH-1361 (new_recipe favorite alert);
          MEH-4150 (approve moved to services/content_publish.publish_recipe).
"""

from datetime import datetime
from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from sqlalchemy.orm import Session, joinedload

from app.auth import require_admin
from app.database import get_db
from app.models import Producer, ProducerRecipe, User
from app.routers.producer_recipes import _serialize
from app.schemas.schemas import (
    ProducerRecipeModerationAction,
    ProducerRecipeOut,
)
from app.services.business_owner import owner_email as _owner_email
from app.services.content_publish import ping_recipe as _ping_recipe
from app.services.content_publish import publish_recipe  # MEH-4150
from app.services.registrations import lock_item
from app.services.content_notifications import (
    notify_recipe_changes_requested,
    notify_recipe_rejected,
)
from app.api_errors import (
    api_error_detail,
    refuse_if_decided_since,
    refuse_if_edited_since,
)

router = APIRouter(prefix="/admin/recipes", tags=["admin-recipes"])


def _producer_is_test(db: Session, producer_id: UUID) -> bool:
    """MEH-2952: the business is a seeded test row — its mail is dropped."""
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    return bool(producer and producer.is_test)


# ---------- List ----------


@router.get("", response_model=list[ProducerRecipeOut])
def admin_list_recipes(
    moderation_status: str | None = Query(
        None,
        pattern="^(pending|approved|rejected|needs_revision|all)$",
    ),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerRecipeOut] | list[dict[str, Any]]:
    """REUSES: admin_experiences.py:37-50 — same status filter shape.
    Default (no filter) returns all moderation states; `all` is the
    explicit equivalent. Newest first so fresh submissions are at the
    top of the admin queue."""
    q = db.query(ProducerRecipe).options(joinedload(ProducerRecipe.products))
    if moderation_status and moderation_status != "all":
        q = q.filter(ProducerRecipe.moderation_status == moderation_status)
    rows = q.order_by(ProducerRecipe.created_at.desc()).all()
    return [_serialize(r) for r in rows]


# Convenience: pending-only queue, the admin's default landing list.
@router.get("/pending", response_model=list[ProducerRecipeOut])
def admin_list_pending_recipes(
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerRecipeOut] | list[dict[str, Any]]:
    rows = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.moderation_status == "pending")
        .order_by(ProducerRecipe.created_at.asc())
        .all()
    )
    return [_serialize(r) for r in rows]


def _load_or_404(db: Session, recipe_id: UUID) -> ProducerRecipe:
    recipe = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe_id)
        .first()
    )
    if not recipe:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("recipe_not_found", "המתכון לא נמצא"),
        )
    return recipe


# ---------- Approve ----------


@router.post(
    "/{recipe_id}/approve",
    response_model=ProducerRecipeOut,
)
def approve_recipe(  # noqa: PLR0913 — all FastAPI-injected
    recipe_id: UUID,
    background_tasks: BackgroundTasks,
    # MEH-4467: the status the admin's list showed (app/api_errors.py).
    expected_status: str | None = Query(default=None, max_length=20),
    # MEH-4900: and the `updated_at` of the text it showed.
    seen_updated_at: datetime | None = Query(default=None),
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    """Approve and publish. published=True flips the recipe onto the
    public producer page (and into the partial index from MEH-588).

    MEH-1361: this is the ONLY code path that makes a recipe publicly
    visible (producers can't set `published` — ProducerRecipeUpdate has
    no such field; every other writer only unpublishes), so the
    new_recipe favorite alert fires here, on the false→true `published`
    transition. A re-approve of an already-published recipe is a no-op
    for alerts; an edit→re-approve cycle counts as newly-visible again
    (the MEH-1338 per-(user, producer, channel) 24h cap also dedupes).
    """
    recipe = _load_or_404(db, recipe_id)
    lock_item(db, recipe)
    refuse_if_decided_since(recipe.moderation_status, expected_status)
    refuse_if_edited_since(recipe.updated_at, seen_updated_at)
    # MEH-4150: shared with the auto-publish of an AI-approved recipe.
    publish_recipe(db, recipe, background_tasks, notify_owner=True)

    recipe = _load_or_404(db, recipe.id)  # type: ignore[arg-type]
    return _serialize(recipe)


# ---------- Request changes ----------


@router.post(
    "/{recipe_id}/request-changes",
    response_model=ProducerRecipeOut,
)
def request_recipe_changes(
    recipe_id: UUID,
    action: ProducerRecipeModerationAction,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    """REUSES: admin_experiences.py:90-118 — `feedback` is required for
    request-changes (admins must tell the producer what to fix)."""
    if not action.feedback:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("admin_feedback_required", "יש לכתוב משוב"),
        )

    recipe = _load_or_404(db, recipe_id)
    lock_item(db, recipe)
    refuse_if_decided_since(recipe.moderation_status, action.expected_status)
    refuse_if_edited_since(recipe.updated_at, action.seen_updated_at)
    was_published = bool(recipe.published)  # MEH-2852
    recipe.moderation_status = "needs_revision"  # type: ignore[assignment]
    recipe.moderation_notes = action.feedback  # type: ignore[assignment]
    recipe.published = False  # type: ignore[assignment]
    db.commit()
    db.refresh(recipe)
    owner_email = _owner_email(db, recipe.producer_id)
    if owner_email:
        background_tasks.add_task(
            notify_recipe_changes_requested,
            owner_email,
            recipe.title,  # type: ignore[arg-type]
            action.feedback,
            test_cause=_producer_is_test(db, recipe.producer_id),  # type: ignore[arg-type]  # MEH-2952
        )
    if was_published:  # MEH-2852: unpublished — queued after the email
        _ping_recipe(background_tasks, db, recipe)
    recipe = _load_or_404(db, recipe.id)  # type: ignore[arg-type]
    return _serialize(recipe)


# ---------- Reject ----------


@router.post(
    "/{recipe_id}/reject",
    response_model=ProducerRecipeOut,
)
def reject_recipe(
    recipe_id: UUID,
    action: ProducerRecipeModerationAction,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    """Reject is terminal — the producer can still submit a new recipe,
    but this one is closed. `feedback` becomes moderation_notes (may be
    empty if the admin doesn't want to give a reason)."""
    recipe = _load_or_404(db, recipe_id)
    lock_item(db, recipe)
    refuse_if_decided_since(recipe.moderation_status, action.expected_status)
    refuse_if_edited_since(recipe.updated_at, action.seen_updated_at)
    was_published = bool(recipe.published)  # MEH-2852
    recipe.moderation_status = "rejected"  # type: ignore[assignment]
    recipe.moderation_notes = action.feedback or ""  # type: ignore[assignment]
    recipe.published = False  # type: ignore[assignment]
    db.commit()
    db.refresh(recipe)
    owner_email = _owner_email(db, recipe.producer_id)
    if owner_email:
        background_tasks.add_task(
            notify_recipe_rejected,
            owner_email,
            recipe.title,  # type: ignore[arg-type]
            action.feedback,
            test_cause=_producer_is_test(db, recipe.producer_id),  # type: ignore[arg-type]  # MEH-2952
        )
    if was_published:  # MEH-2852: unpublished — queued after the email
        _ping_recipe(background_tasks, db, recipe)
    recipe = _load_or_404(db, recipe.id)  # type: ignore[arg-type]
    return _serialize(recipe)
