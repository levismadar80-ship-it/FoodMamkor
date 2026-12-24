# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner profile tools PR)
"""
Module:   mcp_owner_profile
Purpose:  Owner MCP tools for the rest of the business card and the product
          list: change the page's texts (the description, the short line
          under the name, the words about the owner) and its contact
          details (phones, main contact button, email, Instagram, website,
          Facebook; Sapir's choice 13/12), and remove a product.
          Both are preview, then confirm, like every owner write tool.
Touches:  producers (only through the dashboard's own save,
          producer_owner_update.update_owner_producer: same validation, AI
          review and admin pings) · products (owner_page_writes
          .delete_owner_product: the dashboard's delete, photo cleanup
          included) · the owner tools' shared write budget.
Does NOT: change the name, address, categories, photos or licence (the
          dashboard, with Mehamakor's review), or take a producer_id (the
          business comes from the connection).
Related:  services/mcp_owner_page_writes.py (the shared preview, token and
          budget; update_page_details for hours, payment and delivery) ·
          routers/producer_me.py delete_my_product · docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.constants import CONTACT_METHODS
from app.schemas.producer import ProducerUpdate
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _READ, _product_view, _require
from app.services.mcp_owner_page_writes import (
    _CONFIRM,
    _WRITE,
    _apply,
    _confirm_producer_save,
    _clear_list,
    _confirm_flag,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _page_validated,
    _product_id,
    _require_write,
    _stale,
    _version,
)
from app.services.owner_page_writes import delete_owner_product
from app.services.owner_products import own_product_or_404

_EDIT_URL = "producer/dashboard/edit"
_PRODUCTS_URL = "producer/dashboard/offer"

# MCP argument → producers column (ProducerUpdate field), one to one.
TEXT_FIELDS = ("description", "short_description", "owner_bio")
# Sapir 13/12 (decision card): an assistant may also change the contact
# details. Name, address, categories and photos stay dashboard-only.
CONTACT_FIELDS = (
    "phone",
    "secondary_phone",
    "secondary_phone_label",
    "primary_contact_method",
    "contact_email",
    "instagram",
    "website",
    "facebook",
    "tiktok",
)
PROFILE_FIELDS = TEXT_FIELDS + CONTACT_FIELDS
# The phone and the main contact button cannot be emptied: the page needs a way
# to be reached. Everything else can.
CLEARABLE = tuple(
    f
    for f in PROFILE_FIELDS
    if f not in ("description", "phone", "primary_contact_method")
)


def _profile(producer: Any, keys: list[str]) -> dict[str, Any]:
    return {key: getattr(producer, key) for key in keys}


def get_my_profile(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("get_my_profile takes no arguments")
    _require(ctx, "business:read")
    return {
        **_profile(ctx.session.producer, list(PROFILE_FIELDS)),
        "dashboard_url": site_url(_EDIT_URL),
    }


def tool_update_business_profile(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(PROFILE_FIELDS) | {"clear"})
    _require_write(ctx)
    clear = _clear_list(arguments, CLEARABLE)
    data: dict[str, Any] = {k: None for k in clear}
    for key in PROFILE_FIELDS:
        if key in arguments:
            if not isinstance(arguments[key], str) or not arguments[key].strip():
                raise ToolInputError(
                    f"{key} must be text; to remove it, name it in clear"
                )
            data[key] = arguments[key]
    if not data:
        raise ToolInputError("Nothing to change: give at least one field or clear.")
    # Validate now (the same sanitising the save runs), so the preview shows
    # exactly the text that will be stored.
    validated: ProducerUpdate = _page_validated(ProducerUpdate, data)
    clean = validated.model_dump(exclude_unset=True)
    args = {key: clean[key] for key in PROFILE_FIELDS if key in clean}
    keys = sorted(args)
    producer = ctx.session.producer
    tool = "update_business_profile"
    action = "Change the page's " + ", ".join(keys)
    bound = {**args, "clear": clear}
    if not _confirm_flag(arguments):
        before = _profile(producer, keys)
        preview = _page_preview(
            ctx, tool, action, bound, before, args, bound=[before, _version(producer)]
        )
        if producer.status == "approved":
            preview["note"] = (
                "The page is live: Mehamakor may check the new text before it "
                "shows, as it does for a change made in the dashboard."
            )
        return preview
    saved = _confirm_producer_save(
        ctx,
        (tool, bound),
        lambda p: _profile(p, keys),
        validated,
        arguments.get("confirm_token"),
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "page": _profile(saved, keys),
        "dashboard_url": site_url(_EDIT_URL),
    }


def tool_delete_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"product_id"})
    _require_write(ctx)
    db: Session = ctx.db
    producer = ctx.session.producer
    try:
        product = own_product_or_404(db, producer.id, _product_id(arguments))
    except HTTPException:
        raise ToolInputError("No product with that id on this page.") from None
    tool = "delete_product"
    args = {"product_id": str(product.id)}
    action = f"Remove product «{product.name}» from the page"
    if not _confirm_flag(arguments):
        view = _product_view(product)
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            {"product": view},
            {"product": None},
            bound=view,
        )
        preview["note"] = "This cannot be undone: to bring it back she adds it again."
        return preview
    # The token binds the product as she saw it: a product changed since the
    # preview is not removed on an old yes.
    if not _page_token_ok(
        ctx, tool, args, _product_view(product), arguments.get("confirm_token")
    ):
        db.rollback()
        raise _stale()
    deleted = _apply(
        ctx,
        arguments.get("confirm_token"),
        lambda tasks: delete_owner_product(db, product),
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "removed": True,
        "hidden_only": not deleted,
        "dashboard_url": site_url(_PRODUCTS_URL),
    }


_TEXT = {"type": "string", "maxLength": 2000}
_SHORT = {"type": "string", "maxLength": 30}


def _server_max(field: str) -> int:
    """MEH-4443: the limit ProducerUpdate enforces, so the tool never offers more."""
    prop = ProducerUpdate.model_json_schema(mode="validation")["properties"][field]
    for part in (prop, *prop.get("anyOf", [])):
        if "maxLength" in part:
            return int(part["maxLength"])
    raise RuntimeError(f"ProducerUpdate.{field} has no max length")


PROFILE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_my_profile",
        "title": "My page texts",
        "description": (
            "The texts and contact details on her page that "
            "update_business_profile can change: the description, the short "
            "line under the name, about the owner, the phone numbers, the "
            "main contact button, email, Instagram, website, Facebook and TikTok."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "update_business_profile",
        "title": "Change the page's texts",
        "description": (
            "Change the description, the short line under the name "
            "(short_description), the words about the owner (owner_bio), or "
            "the contact details: phone, a second phone and its label, the "
            "main contact button (primary_contact_method), contact_email, "
            "instagram, website, facebook, tiktok. To remove a field, name "
            "it in clear (the phone, the main button and the description cannot be "
            "removed). The name, address and photos are changed in the "
            "dashboard. Preview first, then confirm. Write texts in Hebrew, "
            "in her words."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "description": _TEXT,
                "short_description": {"type": "string", "maxLength": 200},
                "owner_bio": {"type": "string", "maxLength": 300},
                "phone": _SHORT,
                "secondary_phone": _SHORT,
                "secondary_phone_label": {"type": "string", "maxLength": 30},
                "primary_contact_method": {
                    "type": "string",
                    "enum": list(CONTACT_METHODS),
                },
                "contact_email": {
                    "type": "string",
                    "maxLength": _server_max("contact_email"),
                },
                "instagram": {"type": "string", "maxLength": 200},
                "website": {"type": "string", "maxLength": _server_max("website")},
                "facebook": {"type": "string", "maxLength": _server_max("facebook")},
                "tiktok": {"type": "string", "maxLength": _server_max("tiktok")},
                "clear": {
                    "type": "array",
                    "maxItems": len(CLEARABLE),
                    "items": {"type": "string", "enum": list(CLEARABLE)},
                },
                **_CONFIRM,
            },
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "delete_product",
        "title": "Remove a product",
        "description": (
            "Remove one product from her page (product_id from "
            "list_my_products). Preview first, then confirm. It cannot be "
            "undone; to stop selling it for a while, use update_product "
            "with in_stock=false instead."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "product_id": {"type": "string", "maxLength": 40},
                **_CONFIRM,
            },
            "required": ["product_id"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

PROFILE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_my_profile": get_my_profile,
    "update_business_profile": tool_update_business_profile,
    "delete_product": tool_delete_product,
}
