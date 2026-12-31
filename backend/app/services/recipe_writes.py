# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   recipe_writes
Purpose:  Add, change and remove a recipe of a business.
Does NOT: hold a route; routers/producer_recipes.py does.
Related:  backend/app/routers/producer_recipes.py.
History:  Moved out of routers/producer_recipes.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any, cast
from uuid import UUID

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session, joinedload

from app.limits import enforce_cap
from app.models import Producer, ProducerRecipe, Product, User
from app.schemas.schemas import (
    ProducerRecipeCreate,
    ProducerRecipeOut,
    ProducerRecipeUpdate,
)
from app.services import indexnow
from app.services.auth_notifications import notify_admin_new_recipe
from app.services.content_publish import publish_recipe
from app.services.edit_conflict import merge_row_edit
from app.services.image_ownership import assert_own_upload
from app.services.moderation_common import auto_publishable
from app.services.producer_recipe_moderation import validate_producer_recipe
from app.services.registrations import lock_item
from app.api_errors import api_error_detail


def _recipe_test_cause(db: Session, user: User) -> bool:
    """MEH-2952: the submitting business or account is a seeded test row, so
    the admin ping it causes is dropped and logged."""
    if getattr(user, "is_test", False):
        return True
    return bool(
        db.query(Producer.is_test).filter(Producer.id == user.producer_id).scalar()
    )


def _load_with_products(db: Session, recipe_id: Any) -> ProducerRecipe:
    """The recipe re-read with its products, as the create response needs."""
    return cast(
        ProducerRecipe,
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe_id)
        .first(),
    )


def _serialize(recipe: ProducerRecipe) -> dict[str, Any]:
    """Pure dict shape — Pydantic ProducerRecipeOut consumes this.
    `product_ids` is filled from the loaded M2M; callers must eager-load
    `ProducerRecipe.products` first via joinedload."""
    return {
        "id": recipe.id,
        "producer_id": recipe.producer_id,
        "title": recipe.title,
        "description": recipe.description,
        "ingredients": recipe.ingredients,
        "instructions": recipe.instructions,
        "prep_time_min": recipe.prep_time_min,
        "cook_time_min": recipe.cook_time_min,
        "servings": recipe.servings,
        "image_url": recipe.image_url,
        "moderation_status": recipe.moderation_status,
        "moderation_notes": recipe.moderation_notes,
        "published": recipe.published,
        "created_at": recipe.created_at,
        "updated_at": recipe.updated_at,
        "product_ids": [p.id for p in (recipe.products or [])],
    }


def _validate_product_ids(
    db: Session, producer_id: UUID, product_ids: list[UUID]
) -> list[Product]:
    """Resolve product_ids → Product rows, raising 422 if any product
    is missing OR belongs to another producer.

    Cross-producer linking would let producer A's recipe surface on
    producer B's catalog page — a privacy + brand leak. This is the
    DB-level safety net for FINDER#6 in the MEH-588 adversarial review.
    """
    if not product_ids:
        return []
    # Deduplicate while preserving caller intent.
    unique_ids = list(dict.fromkeys(product_ids))
    # MEH-2312: a recipe can only promote a published product.
    products = (
        db.query(Product)
        .filter(
            Product.id.in_(unique_ids),
            Product.is_draft.is_(False),
            Product.hidden_by_admin_at.is_(None),  # MEH-3926
        )
        .all()
    )
    found_ids = {p.id for p in products}
    missing = [pid for pid in unique_ids if pid not in found_ids]
    if missing:
        raise HTTPException(
            status_code=422,
            # MEH-1943 chunk 2: Hebrew message; the raw UUIDs move to params.
            detail={
                "code": "products_not_found",
                "message": "חלק מהמוצרים לא נמצאו",
                "params": {"product_ids": [str(p) for p in missing]},
            },
        )
    foreign = [p.id for p in products if p.producer_id != producer_id]
    if foreign:
        # 422, not 403 — the body shape is wrong, not the auth.
        raise HTTPException(
            status_code=422,
            detail=api_error_detail(
                "recipe_products_not_owned",
                "כל המוצרים המקושרים חייבים להיות שייכים לעסק",
            ),
        )
    return products


def create_recipe_for(
    db: Session,
    user: User,
    data: ProducerRecipeCreate,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """The create route's work after its auth, shared with the owner MCP tool
    (services/mcp_owner_recipes.py): cap, product ownership, AI check,
    insert, publish or admin ping. Returns the serialized recipe."""
    if not user.producer_id:
        raise HTTPException(
            status_code=403,
            detail=api_error_detail("no_linked_business", "לא נמצא עסק מקושר"),
        )

    # MEH-3022: per-business cap (app/limits.py), before the moderation call
    # so a capped business does not spend an Anthropic request.
    enforce_cap(
        db.query(ProducerRecipe)
        .filter(ProducerRecipe.producer_id == user.producer_id)
        .count(),
        "recipes",
    )
    products = _validate_product_ids(db, user.producer_id, data.product_ids)  # type: ignore[arg-type]
    assert_own_upload(user, data.image_url)  # MEH-3247, strict as a post (MEH-4900)

    verdict = validate_producer_recipe(data.model_dump(mode="json"))
    if verdict["status"] == "REJECTED":
        raise HTTPException(
            status_code=400,
            detail={
                "error": "recipe_rejected",
                "reason": verdict.get("reason") or "התוכן לא מתאים לפלטפורמה",
            },
        )

    # Pre-check passed Claude OR was FLAGGED → still pending for human admin.
    # FLAGGED notes are surfaced in `moderation_notes` so the admin queue card
    # shows Claude's concern alongside the recipe.
    recipe = ProducerRecipe(
        producer_id=user.producer_id,
        title=data.title,
        description=data.description,
        ingredients=data.ingredients,
        instructions=data.instructions,
        prep_time_min=data.prep_time_min,
        cook_time_min=data.cook_time_min,
        servings=data.servings,
        image_url=data.image_url,
        moderation_status="pending",
        moderation_notes=verdict.get("reason"),
        published=False,
    )
    recipe.products = products
    db.add(recipe)
    db.commit()
    db.refresh(recipe)

    if auto_publishable(verdict):
        # MEH-4150: nothing for the admin to approve, so no queue ping.
        publish_recipe(db, recipe, background_tasks, notify_owner=False)
        return _serialize(_load_with_products(db, recipe.id))

    # MEH-1000: ping admin that the queue grew. Capture primitives NOW —
    # expire_on_commit + session close would break lazy access inside the
    # background task. REUSES: auth.py:527-535 (registration notify pattern).
    producer_name = (
        db.query(Producer.name).filter(Producer.id == user.producer_id).scalar() or ""
    )
    background_tasks.add_task(
        notify_admin_new_recipe,
        producer_name,
        recipe.title,  # type: ignore[arg-type]
        test_cause=_recipe_test_cause(db, user),  # MEH-2952
    )

    recipe = (
        db.query(ProducerRecipe)  # type: ignore[assignment]
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe.id)
        .first()
    )
    return _serialize(recipe)


def _public_urls(db: Session, recipe: ProducerRecipe) -> list[str]:
    """MEH-2852: the recipe's page URLs while ``get_public_recipe`` below
    serves it (published + approved, under a live business with a slug);
    otherwise none — a draft or a pending edit is never announced."""
    if not (recipe.published and recipe.moderation_status == "approved"):
        return []
    producer = db.query(Producer).filter(Producer.id == recipe.producer_id).first()
    if not indexnow.is_public_business(producer):
        return []
    return indexnow.recipe_urls(producer, recipe.id)


# Content fields that, when changed, force a re-moderation cycle. Pure
# metadata (image_url, prep/cook/servings, product_ids) does NOT trigger
# re-moderation — Claude only reads textual content anyway.
_CONTENT_FIELDS = ("title", "description", "ingredients", "instructions")


def _remoderate(recipe: ProducerRecipe, *, was_approved: bool) -> bool:
    """A content edit: re-run the AI check on the new text. Raises 400 on
    REJECTED; otherwise the recipe leaves the site and waits (pending), and
    the answer says whether to publish now (MEH-4150): the model really
    approved it AND it was already up. One waiting for the admin, or sent
    back by her, stays hers whatever the model says."""
    # Re-moderate and reset the publish flag. The admin queue gets a fresh
    # card; existing published state is dropped because the content the
    # admin previously saw is no longer current.
    recipe.published = False  # type: ignore[assignment]
    recipe.moderation_status = "pending"  # type: ignore[assignment]
    verdict = validate_producer_recipe(
        {
            "title": recipe.title,
            "description": recipe.description,
            "ingredients": recipe.ingredients,
            "instructions": recipe.instructions,
        }
    )
    if verdict["status"] == "REJECTED":
        raise HTTPException(
            status_code=400,
            detail={
                "error": "recipe_rejected",
                "reason": verdict.get("reason") or "התוכן לא מתאים לפלטפורמה",
            },
        )
    recipe.moderation_notes = verdict.get("reason")  # type: ignore[assignment]
    return was_approved and auto_publishable(verdict)


def update_recipe_for(
    db: Session,
    user: User,
    recipe: ProducerRecipe,
    data: ProducerRecipeUpdate,
    background_tasks: BackgroundTasks,
) -> dict[str, Any]:
    """The edit route's work on a recipe the caller owns, shared with the
    owner MCP tool: re-moderation of changed text, publish or admin ping,
    IndexNow. Returns the serialized recipe."""
    # MEH-4900: held until the text the model read is saved, so a second edit
    # waits and is read by the model itself.
    lock_item(db, recipe)
    data = merge_row_edit(  # MEH-3625
        db,
        recipe,
        data,
        ProducerRecipeOut,
        unordered=("product_ids",),
        read=_serialize,
    )
    payload = data.model_dump(exclude_unset=True)
    assert_own_upload(user, payload.get("image_url"), recipe.image_url)  # MEH-3247
    # MEH-1000: remember where the recipe stood BEFORE this edit — a
    # content change below always resets to "pending", and the admin ping
    # should fire only when the recipe (re-)ENTERS the queue (e.g.
    # needs_revision → pending resubmit), not on every edit of an
    # already-pending card.
    prev_status = recipe.moderation_status
    # MEH-2852: read BEFORE the edit — a content edit unpublishes the recipe.
    urls_before = _public_urls(db, recipe)
    content_changed = False
    publish_now = False  # MEH-4150: the model approved the new text
    # MEH-4150: _remoderate unpublishes first, so publish_recipe cannot tell
    # a re-publish from a first one; without this the favourites would get a
    # second «מתכון חדש» for an edit.
    was_public = bool(recipe.published)

    for field, value in payload.items():
        if field == "product_ids":
            # None means "no change"; an explicit empty list clears links.
            if value is not None:
                recipe.products = _validate_product_ids(db, user.producer_id, value)  # type: ignore[arg-type]
            continue
        if field in _CONTENT_FIELDS and value != getattr(recipe, field):
            content_changed = True
        setattr(recipe, field, value)

    if content_changed:
        publish_now = _remoderate(recipe, was_approved=bool(prev_status == "approved"))

    if not publish_now:  # publish_recipe commits the edit and the approval as one
        db.commit()
        db.refresh(recipe)

    if publish_now:
        # MEH-4150: the model approved the new text — back on the site, and
        # nothing for the admin to approve, so no queue ping.
        publish_recipe(
            db, recipe, background_tasks, notify_owner=False, was_public=was_public
        )
    elif content_changed and prev_status != "pending":
        # MEH-1000: resubmit-after-needs_revision (or an edit to an already
        # approved/rejected recipe) puts a fresh card in the admin queue —
        # same fire-and-forget ping as create.
        producer_name = (
            db.query(Producer.name).filter(Producer.id == user.producer_id).scalar()
            or ""
        )
        background_tasks.add_task(
            notify_admin_new_recipe,
            producer_name,
            recipe.title,  # type: ignore[arg-type]
            test_cause=_recipe_test_cause(db, user),  # MEH-2952
        )

    recipe = cast(  # re-read of the row just committed
        ProducerRecipe,
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe.id)
        .first(),
    )
    # MEH-2852: queued after the admin email — background tasks run in
    # order, so the ping's 5s timeout never holds the email. The page
    # changed (metadata edit) or went away (content edit → unpublished).
    # MEH-4150: an auto-published edit pings twice (here and in
    # publish_recipe): the same URLs sent twice, harmless; kept for C901.
    indexnow.schedule(background_tasks, urls_before + _public_urls(db, recipe))
    return _serialize(recipe)


def delete_recipe_for(
    db: Session, recipe: ProducerRecipe, background_tasks: BackgroundTasks
) -> None:
    """Delete a recipe the caller owns and tell IndexNow its page went;
    shared with the owner MCP tool."""
    removed_urls = _public_urls(db, recipe)  # MEH-2852: before the row goes
    db.delete(recipe)
    db.commit()
    indexnow.schedule(background_tasks, removed_urls)
