"""
Module:   producer_recipes
Purpose:  Producer-self CRUD + public read for producer-owned recipes
          (MEH-589 chunk 2/4 of the producer-recipes epic).
Touches:  producer_recipes + producer_recipe_products tables; calls
          Claude Haiku via services/producer_recipe_moderation.
Does NOT: handle admin moderation queue — see admin_recipes.py.
          Does not own the schema — see MEH-588 migration f4c8a91e2b07
          and models.py:1053-1142 ProducerRecipe + Table.
Related:  app/routers/experiences.py:1-350 (canonical analog);
          app/routers/admin_recipes.py (admin moderation sibling);
          app/services/producer_recipe_moderation.py (Claude call).
History:  MEH-589 (creation; chunk 1 = MEH-588 schema; chunks 3-4 = UI).
"""

from typing import Any
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from sqlalchemy.orm import Session, joinedload

from app.auth import require_producer, require_verified_producer
from app.database import get_db
from app.services.offer_supply import public_recipes_query, published_recipe
from app.services.producer_listing import is_business  # MEH-2459
from app.models import Producer, ProducerRecipe, User
from app.rate_limit import limiter, public_read_key
from app.schemas.schemas import (
    ProducerRecipeCreate,
    ProducerRecipeOut,
    ProducerRecipeUpdate,
    PublicRecipeRef,
    SeasonalRecipeOut,
)
from app.services import create_once
from app.services import retired_slugs  # MEH-3342
from app.services.cert_badges import in_season_now_clause  # MEH-4406
from app.services.recipe_writes import (
    _load_with_products,
    _serialize,
    create_recipe_for,
    delete_recipe_for,
    update_recipe_for,
)

router = APIRouter(tags=["producer-recipes"])


# ---------- Serialization ----------


def _serialize_public(recipe: ProducerRecipe) -> dict[str, Any]:
    """The same shape for a reader of the page. moderation_notes is what the
    reviewer wrote to the owner (MEH-4467), so it goes to her and the admin only."""
    return {**_serialize(recipe), "moderation_notes": None}


# ---------- M2M product validation ----------


# ---------- Producer self — CRUD ----------


@router.post(
    "/producers/me/recipes",
    response_model=ProducerRecipeOut,
    status_code=201,
)
@limiter.limit("10/hour")
def create_my_recipe(
    request: Request,  # required by slowapi
    data: ProducerRecipeCreate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    """Submit a new recipe. Mirrors experiences.py:201-272:
    1. Hand off to Claude Haiku via validate_producer_recipe
    2. REJECTED → HTTP 400 (blocked, nothing persisted)
    3. APPROVED by the model → published at once (MEH-4150, Sapir 02/12).
       FLAGGED, or an APPROVED the AI never gave (fail-open) → persist as
       moderation_status='pending', admin reviews next
    4. The Claude verdict is stored in moderation_notes so admins
       see Claude's signal in the queue
    """
    once = create_once.look(
        request,
        db,
        ProducerRecipe,
        user.producer_id,
        ProducerRecipe.moderation_status != "rejected",
    )
    if once.saved is not None:
        return _serialize(_load_with_products(db, once.saved.id))
    with once.naming(db):
        return create_recipe_for(db, user, data, background_tasks)


@router.get(
    "/producers/me/recipes",
    response_model=list[ProducerRecipeOut],
)
def list_my_recipes(
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[ProducerRecipeOut] | list[dict[str, Any]]:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="לא נמצא עסק מקושר")
    rows = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.producer_id == user.producer_id)
        .order_by(ProducerRecipe.created_at.desc())
        .all()
    )
    return [_serialize(r) for r in rows]


@router.get(
    "/producers/me/recipes/{recipe_id}",
    response_model=ProducerRecipeOut,
)
def get_my_recipe(
    recipe_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="לא נמצא עסק מקושר")
    recipe = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe_id)
        .first()
    )
    # Use 404 instead of 403 on cross-producer access so existence of
    # another producer's recipe is not leaked (REUSES experiences.py:181).
    if not recipe or recipe.producer_id != user.producer_id:
        raise HTTPException(status_code=404, detail="המתכון לא נמצא")
    return _serialize(recipe)


@router.patch(
    "/producers/me/recipes/{recipe_id}",
    response_model=ProducerRecipeOut,
)
@limiter.limit("10/hour")
def update_my_recipe(  # noqa: PLR0913 — all 6 args are FastAPI-injected (slowapi request, path id, body, BackgroundTasks, auth dep, db dep); MEH-1000 added the notify hop
    request: Request,  # required by slowapi
    recipe_id: UUID,
    data: ProducerRecipeUpdate,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="לא נמצא עסק מקושר")

    recipe = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(ProducerRecipe.id == recipe_id)
        .first()
    )
    if not recipe or recipe.producer_id != user.producer_id:
        raise HTTPException(status_code=404, detail="המתכון לא נמצא")
    return update_recipe_for(db, user, recipe, data, background_tasks)


@router.delete("/producers/me/recipes/{recipe_id}", response_model=None)
@limiter.limit("60/hour")  # MEH-3022
def delete_my_recipe(
    request: Request,  # required by slowapi (MEH-3022)
    recipe_id: UUID,
    background_tasks: BackgroundTasks,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not user.producer_id:
        raise HTTPException(status_code=403, detail="לא נמצא עסק מקושר")
    recipe = db.query(ProducerRecipe).filter(ProducerRecipe.id == recipe_id).first()
    if not recipe or recipe.producer_id != user.producer_id:
        raise HTTPException(status_code=404, detail="המתכון לא נמצא")
    delete_recipe_for(db, recipe, background_tasks)
    return {"detail": "Recipe deleted"}


# ---------- Public read (no auth) ----------


def _published_recipe(
    db: Session, producer_id: Any, recipe_id: UUID
) -> ProducerRecipe | None:
    return (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(
            ProducerRecipe.id == recipe_id,
            ProducerRecipe.producer_id == producer_id,
            *published_recipe(),
        )
        .first()
    )


def _resolve_producer_by_slug(
    db: Session, slug: str, recipe_id: UUID | None = None
) -> Producer:
    """REUSES: producers.py:143 — slug + status='approved' filter.
    404 instead of 403 to avoid leaking pending/rejected producers.

    MEH-3342: with ``recipe_id``, slug_moved is answered only when that
    recipe is published under the business the old slug now points at —
    an unknown, unpublished or foreign id stays a plain 404, so the old
    slug never 301s a reader to a page that is not there."""
    producer = (
        db.query(Producer)
        .filter(Producer.slug == slug, is_business())  # MEH-2459
        .first()
    )
    if not producer:
        # MEH-3342: a recipe link from before the business was renamed. Same
        # contract as producers.py by-slug (MEH-3336): still a 404, carrying
        # the current slug so the page edge (middleware.js) can 301.
        new_slug = retired_slugs.moved_to(db, slug)
        if new_slug and recipe_id is not None:
            owner = (
                db.query(Producer)
                .filter(Producer.slug == new_slug, is_business())
                .first()
            )
            if owner is None or not _published_recipe(db, owner.id, recipe_id):
                new_slug = None
        if new_slug:
            raise HTTPException(
                status_code=404,
                detail={
                    "code": "slug_moved",
                    "message": "בית העסק עבר לכתובת חדשה",
                    "slug": new_slug,
                },
            )
        raise HTTPException(status_code=404, detail="בית העסק לא נמצא")
    return producer


# MEH-4447 — the home page «מתכונים מהעונה» block. A recipe belongs here when
# its business is live and its season mark (`in_season_until`, set by an admin, or since MEH-4406 its category's calendar season,
# the same mark behind «עכשיו בעונה») has not expired on the Israel calendar.
SEASONAL_RECIPES_LIMIT = 6


@router.get("/recipes/in-season", response_model=list[SeasonalRecipeOut])
# Same limit as the other public recipe reads.
@limiter.limit("120/minute", key_func=public_read_key)
def list_in_season_recipes(
    request: Request,
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    rows = (
        public_recipes_query(db)
        .add_columns(Producer.slug, Producer.name)
        .filter(
            Producer.slug.isnot(None),
            in_season_now_clause(),  # MEH-4406: mark OR calendar season
        )
        .order_by(ProducerRecipe.created_at.desc())
        .limit(SEASONAL_RECIPES_LIMIT)
        .all()
    )
    return [
        {
            "id": recipe.id,
            "title": recipe.title,
            "image_url": recipe.image_url,
            "producer_slug": slug,
            "producer_name": name,
        }
        for recipe, slug, name in rows
    ]


@router.get("/recipes/public", response_model=list[PublicRecipeRef])
@limiter.limit("120/minute", key_func=public_read_key)
def list_public_recipe_refs(
    request: Request,
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    """Every published recipe, by address only: the site's sitemap. MEH-4467: it
    asked /producers/{slug}/recipes once per business."""
    rows = (
        public_recipes_query(db)
        .filter(Producer.slug.isnot(None))
        .order_by(Producer.slug, ProducerRecipe.created_at.desc(), ProducerRecipe.id)
        .with_entities(ProducerRecipe.id, Producer.slug)
        .all()
    )
    return [{"id": recipe_id, "producer_slug": slug} for recipe_id, slug in rows]


@router.get(
    "/producers/{slug}/recipes",
    response_model=list[ProducerRecipeOut],
)
@limiter.limit("120/minute", key_func=public_read_key)
def list_public_recipes(
    request: Request,
    slug: str,
    db: Session = Depends(get_db),
) -> list[ProducerRecipeOut] | list[dict[str, Any]]:
    """Only published + approved recipes for an approved producer.
    Matches the partial index on (published, moderation_status) WHERE
    published=true from migration f4c8a91e2b07.
    """
    producer = _resolve_producer_by_slug(db, slug)
    rows = (
        db.query(ProducerRecipe)
        .options(joinedload(ProducerRecipe.products))
        .filter(
            ProducerRecipe.producer_id == producer.id,
            *published_recipe(),
        )
        .order_by(ProducerRecipe.created_at.desc())
        .all()
    )
    return [_serialize_public(r) for r in rows]


@router.get(
    "/producers/{slug}/recipes/{recipe_id}",
    response_model=ProducerRecipeOut,
)
@limiter.limit("120/minute", key_func=public_read_key)
def get_public_recipe(
    request: Request,
    slug: str,
    recipe_id: UUID,
    db: Session = Depends(get_db),
) -> ProducerRecipeOut | dict[str, Any]:
    producer = _resolve_producer_by_slug(db, slug, recipe_id)
    recipe = _published_recipe(db, producer.id, recipe_id)
    if not recipe:
        raise HTTPException(status_code=404, detail="המתכון לא נמצא")
    return _serialize_public(recipe)
