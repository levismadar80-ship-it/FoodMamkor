# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner recipe tools PR)
"""
Module:   mcp_owner_recipes
Purpose:  Owner MCP tools for the business's recipes: list them, add one,
          edit one, delete one. Writes are preview, then confirm, like every
          owner write tool.
Touches:  producer_recipes (+ its product links), only through the
          dashboard's own paths (routers/producer_recipes.create_recipe_for /
          update_recipe_for / delete_recipe_for: the cap, the AI check of the
          text, publish or the admin queue, IndexNow) · the owner tools'
          shared write budget.
Does NOT: set or change a recipe's photo (dashboard), or approve a recipe
          (the admin queue does when the AI check does not).
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/producer_recipes.py · docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable
from uuid import UUID

from sqlalchemy.orm import Query, Session, joinedload

from app.models import ProducerRecipe
from app.routers.producer_recipes import create_recipe_for, delete_recipe_for
from app.routers.producer_recipes import update_recipe_for
from app.schemas.recipes_outreach import RECIPE_MAX_SERVINGS
from app.schemas.schemas import ProducerRecipeCreate, ProducerRecipeUpdate
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale
from app.services.producer_me_writes import _lock_producer_updates

if TYPE_CHECKING:  # it imports this module
    from app.services.mcp_owner_tools import OwnerContext

_RECIPES_URL = "producer/dashboard/recipes"
_FIELDS = (
    "title",
    "description",
    "ingredients",
    "instructions",
    "prep_time_min",
    "cook_time_min",
    "servings",
    "product_ids",
)
_TEXT_FIELDS = ("title", "description", "ingredients", "instructions")
_CHECK_NOTE = (
    "A new or changed text goes through Mehamakor's automatic check. If it "
    "passes it is on her page at once; otherwise it waits for a person at "
    "Mehamakor, and is off her page until then."
)


def _recipe_view(recipe: ProducerRecipe) -> dict[str, Any]:
    view: dict[str, Any] = {"recipe_id": str(recipe.id)}
    for key in _FIELDS[:-1]:
        view[key] = getattr(recipe, key)
    view["product_ids"] = [str(p.id) for p in (recipe.products or [])]
    view["status"] = recipe.moderation_status
    view["published"] = bool(recipe.published)
    view["has_photo"] = bool(recipe.image_url)
    slug = recipe.producer.slug if recipe.producer is not None else None
    live = recipe.published and recipe.moderation_status == "approved" and slug
    view["url"] = site_url(f"{slug}/recipes/{recipe.id}") if live else None
    return view


def _her_recipes(ctx: OwnerContext) -> Query[ProducerRecipe]:
    return (
        ctx.db.query(ProducerRecipe)
        .options(
            joinedload(ProducerRecipe.products), joinedload(ProducerRecipe.producer)
        )
        .filter(ProducerRecipe.producer_id == ctx.session.producer.id)
    )


def tool_list_my_recipes(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_recipes takes no arguments")
    _require(ctx, "business:read")
    rows = _her_recipes(ctx).order_by(ProducerRecipe.created_at.desc()).all()
    return {
        "recipes": [_recipe_view(r) for r in rows],
        "dashboard_url": site_url(_RECIPES_URL),
    }


def _own_recipe(ctx: OwnerContext, raw: Any, *, lock: bool = False) -> ProducerRecipe:
    try:
        recipe_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError("recipe_id must be an id from list_my_recipes") from None
    query = _her_recipes(ctx).filter(ProducerRecipe.id == recipe_id)
    if lock:
        query = query.populate_existing().with_for_update(of=ProducerRecipe)
    recipe = query.first()
    if recipe is None:
        raise ToolInputError("No recipe with that id in this business.")
    return recipe


def _recipe_input(arguments: dict[str, Any]) -> dict[str, Any]:
    return {key: arguments[key] for key in _FIELDS if key in arguments}


def _json_ready(model: Any) -> dict[str, Any]:
    dumped: dict[str, Any] = model.model_dump(mode="json", exclude_unset=True)
    dumped.pop("image_url", None)
    return dumped


def _recipe_saved(action: str, recipe: ProducerRecipe | None) -> dict[str, Any]:
    out: dict[str, Any] = {"preview": False, "applied": True, "action": action}
    if recipe is not None:
        out["recipe"] = _recipe_view(recipe)
    out["dashboard_url"] = site_url(_RECIPES_URL)
    return out


def tool_create_recipe(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(_FIELDS))
    _require_write(ctx)
    user = ctx.session.user
    if not user.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then recipes can be added."
        )
    new: ProducerRecipeCreate = _page_validated(
        ProducerRecipeCreate, _recipe_input(arguments)
    )
    args = _json_ready(new)
    db: Session = ctx.db
    tool = "create_recipe"
    action = f"Add the recipe «{new.title}» (no photo)"

    def held() -> dict[str, int]:
        return {"recipes": int(_her_recipes(ctx).count())}

    if not _confirm_flag(arguments):
        preview = _page_preview(ctx, tool, action, args, held(), args)
        preview["note"] = _CHECK_NOTE
        return preview
    # Two confirms with one token must not both pass the check before either
    # spends it (REUSES: mcp_owner_page_writes.tool_create_product).
    _lock_producer_updates(db, ctx.session.producer.id)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, held(), token):
        db.rollback()
        raise _stale()
    # The dashboard's create route allows 10 an hour; every try counts.
    saved: dict[str, Any] = _apply(
        ctx,
        token,
        lambda tasks: create_recipe_for(db, user, new, tasks),
        attempts=(tool, "10/hour"),
    )
    return _recipe_saved(action, _own_recipe(ctx, saved["id"]))


def _edit_bound(recipe: ProducerRecipe) -> dict[str, Any]:
    view = _recipe_view(recipe)
    return {k: view[k] for k in (*_FIELDS, "status", "published")}


def tool_update_recipe(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"recipe_id", *_FIELDS})
    _require_write(ctx)
    db: Session = ctx.db
    recipe = _own_recipe(ctx, arguments.get("recipe_id"))
    picked = _recipe_input(arguments)
    if not picked:
        raise ToolInputError("Nothing to change: give at least one field.")
    edit: ProducerRecipeUpdate = _page_validated(ProducerRecipeUpdate, picked)
    changes = _json_ready(edit)
    tool = "update_recipe"
    args = {"recipe_id": str(recipe.id), **changes}
    action = f"Change the recipe «{recipe.title}»"
    if not _confirm_flag(arguments):
        seen = _recipe_view(recipe)
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            {k: seen.get(k) for k in changes},
            changes,
            bound=_edit_bound(recipe),
        )
        if any(k in _TEXT_FIELDS for k in changes):
            preview["note"] = _CHECK_NOTE
        return preview
    recipe = _own_recipe(ctx, recipe.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _edit_bound(recipe), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    _apply(
        ctx,
        token,
        lambda tasks: update_recipe_for(db, user, recipe, edit, tasks),
        attempts=(tool, "10/hour"),
    )
    return _recipe_saved(action, _own_recipe(ctx, recipe.id))


def tool_delete_recipe(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"recipe_id"})
    _require_write(ctx)
    db: Session = ctx.db
    recipe = _own_recipe(ctx, arguments.get("recipe_id"))
    tool = "delete_recipe"
    args = {"recipe_id": str(recipe.id)}
    action = f"Delete the recipe «{recipe.title}» for good (it cannot be undone)"
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx,
            tool,
            action,
            args,
            {"title": recipe.title, "published": bool(recipe.published)},
            {"deleted": True},
            bound=_edit_bound(recipe),
        )
    recipe = _own_recipe(ctx, recipe.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _edit_bound(recipe), token):
        db.rollback()
        raise _stale()
    _apply(ctx, token, lambda tasks: delete_recipe_for(db, recipe, tasks))
    return _recipe_saved(action, None)


# ------------------------------------------------------ tool list

_MINUTES = {"type": "integer", "minimum": 0, "maximum": 1440}
_PROPERTIES: dict[str, Any] = {
    "title": {"type": "string", "maxLength": 200},
    "description": {"type": "string", "maxLength": 2000},
    "ingredients": {"type": "string", "maxLength": 5000},
    "instructions": {"type": "string", "maxLength": 10000},
    "prep_time_min": _MINUTES,
    "cook_time_min": _MINUTES,
    "servings": {"type": "integer", "minimum": 1, "maximum": RECIPE_MAX_SERVINGS},
    "product_ids": {
        "type": "array",
        "maxItems": 10,
        "items": {"type": "string", "maxLength": 40},
    },
}
_RECIPE_ID = {"recipe_id": {"type": "string", "maxLength": 40}}

RECIPE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_recipes",
        "title": "My recipes",
        "description": (
            "Her business's recipes, newest first: the text, times, servings, "
            "linked products, whether each is on her page or waiting for a "
            "check, and each recipe_id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "create_recipe",
        "title": "Add a recipe",
        "description": (
            "Add a recipe to her page. ingredients and instructions are plain "
            "text, one item or step per line. product_ids (from "
            "list_my_products) link her own products to it. Times in minutes. "
            "The text goes through Mehamakor's check; a photo is added in the "
            "dashboard. Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_PROPERTIES, **_CONFIRM},
            "required": ["title", "ingredients", "instructions"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "update_recipe",
        "title": "Edit a recipe",
        "description": (
            "Change one of her recipes: give only the fields to change. "
            "product_ids replaces the linked products ([] removes them). A "
            "changed text goes through Mehamakor's check again. recipe_id from "
            "list_my_recipes. Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_RECIPE_ID, **_PROPERTIES, **_CONFIRM},
            "required": ["recipe_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "delete_recipe",
        "title": "Delete a recipe",
        "description": (
            "Delete one of her recipes for good; it leaves her page and cannot "
            "be brought back. recipe_id from list_my_recipes. Preview first, "
            "then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_RECIPE_ID, **_CONFIRM},
            "required": ["recipe_id"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

RECIPE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_recipes": tool_list_my_recipes,
    "create_recipe": tool_create_recipe,
    "update_recipe": tool_update_recipe,
    "delete_recipe": tool_delete_recipe,
}
