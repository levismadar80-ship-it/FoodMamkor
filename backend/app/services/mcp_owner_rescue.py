# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner rescue-bag tools PR)
"""
Module:   mcp_owner_rescue
Purpose:  Owner MCP tools for rescue bags: list today's and tomorrow's bags,
          publish one, and cancel one. Writes are preview, then confirm,
          like every owner write tool.
Touches:  rescue_offers (and their open reservations on cancel), only through
          the dashboard's own paths (routers/rescue.create_offer_for /
          cancel_offer_for: the pilot and paid-tool gates, the AI check of an
          item's text, the new-bag alert, buyer emails and refund mail) · the
          owner tools' shared write budget.
Does NOT: upload an item photo (dashboard), mark a reservation handed, paid
          or no-show (the counter screen in the dashboard), or touch group
          buys, events or workshops.
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/rescue.py create_offer / cancel_offer · docs/MCP.md
          «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models.models import RESCUE_MAX_QTY_PER_OFFER, ProducerLocation, RescueOffer
from app.models.models import RescueOrder
from app.services.rescue_offer_writes import (
    _offer_for_update,
    cancel_offer_for,
    create_offer_for,
)
from app.schemas.rescue import RescueOfferCreate
from app.schemas.rescue_schedule import MAX_AGOROT
from app.services.capabilities import bags_open
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_confirm_token import dry_run, kept_note
from app.services.mcp_owner_page import _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _http_message
from app.services.mcp_owner_page_writes import _known_page_args, _page_preview
from app.services.mcp_owner_page_writes import _page_token_ok, _page_validated
from app.services.mcp_owner_page_writes import _require_write, _stale
from app.services.producer_me_writes import _lock_producer_updates
from app.services.rescue_reads import (
    business_bag_ratings,
    business_offers_today,
    rescue_bags_enabled,
)
from app.utils.clock import israel_today

_RESCUE_URL = "producer/dashboard/rescue"
_SHEKEL_FIELDS = {
    "price_ils": "price_agorot",
    "value_min_ils": "value_min_agorot",
    "value_max_ils": "value_max_agorot",
}
_INPUT = (
    "producer_location_id",
    "date",
    "qty_total",
    "price_ils",
    "value_min_ils",
    "value_max_ils",
    "pickup_start",
    "pickup_end",
    "cancel_until",
    "product_id",
    "item_name",
    "item_description",
    "reason",
)


def _flag_gate() -> None:
    """The pilot flag every rescue route carries (require_rescue_enabled)."""
    if not rescue_bags_enabled():
        raise ToolInputError("Rescue bags are not open on Mehamakor yet.")


def _bags_gate(ctx: Any) -> None:
    """The route's flag and capability gates, as tool errors."""
    _flag_gate()
    try:
        bags_open(current_user=ctx.session.user, db=ctx.db)
    except HTTPException as exc:
        raise ToolInputError(_http_message(exc)) from None
    if not ctx.session.user.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then a bag can be published."
        )


def _as_text(value: Any) -> Any:
    isoformat = getattr(value, "isoformat", None)
    return isoformat() if callable(isoformat) else value


def _bag_view(row: dict[str, Any]) -> dict[str, Any]:
    view = {
        key: (str(value) if isinstance(value, UUID) else _as_text(value))
        for key, value in row.items()
        if key != "id"
    }
    return {"bag_id": str(row["id"]), **view}


def _todays_bags(ctx: Any) -> list[dict[str, Any]]:
    rows = business_offers_today(
        ctx.db, producer_id=ctx.session.producer.id, today=israel_today()
    )
    return [_bag_view(row) for row in rows]


def tool_list_my_rescue_bags(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_rescue_bags takes no arguments")
    _require(ctx, "business:read")
    _flag_gate()
    ratings = business_bag_ratings(ctx.db, producer_id=ctx.session.producer.id)
    # Buyers' own words were promised to the business alone, not to its AI app.
    del ratings["written"]
    return {
        "rescue_bags": _todays_bags(ctx),
        "bag_ratings": ratings,
        "dashboard_url": site_url(_RESCUE_URL),
    }


def _schema_data(arguments: dict[str, Any]) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for key in _INPUT:
        if key not in arguments:
            continue
        value = arguments[key]
        if key in _SHEKEL_FIELDS:
            if not isinstance(value, (int, float)) or isinstance(value, bool):
                raise ToolInputError(f"{key} must be a number of shekels")
            data[_SHEKEL_FIELDS[key]] = round(value * 100)
        else:
            data[key] = value
    return data


def _saved(action: str, offer: RescueOffer) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "bag_id": str(offer.id),
        "status": offer.status,
        "dashboard_url": site_url(_RESCUE_URL),
    }


def _bag_as_saved(offer: RescueOffer) -> dict[str, Any]:
    def shekels(agorot: Any) -> float | None:
        return None if agorot is None else agorot / 100

    return {
        "item_name": offer.item_name,
        "value_min_ils": shekels(offer.value_min_agorot),
        "value_max_ils": shekels(offer.value_max_agorot),
    }


def tool_create_rescue_bag(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(_INPUT))
    _require_write(ctx)
    _bags_gate(ctx)
    validated: RescueOfferCreate = _page_validated(
        RescueOfferCreate, _schema_data(arguments)
    )
    args = {key: arguments[key] for key in _INPUT if key in arguments}
    db: Session = ctx.db
    tool = "create_rescue_bag"

    def action_of(name: str | None) -> str:
        return (
            f'Publish {validated.qty_total} × "{name or "surprise bag"}" for '
            f"{validated.date.isoformat()} at {arguments.get('price_ils')} ILS each"
        )

    def listed() -> dict[str, Any]:
        return {"bags_listed": len(_todays_bags(ctx))}

    if not _confirm_flag(arguments):
        kept = dry_run(
            db,
            lambda tasks: create_offer_for(
                db, ctx.session.user, validated, tasks, dry_run=True
            ),
            _bag_as_saved,
            _http_message,
        )
        # Her words, except where the save has its own (rescue_items.py).
        after = {
            **args,
            **{k: v for k, v in kept.items() if v is not None or k in args},
        }
        action = action_of(kept["item_name"])
        preview = _page_preview(ctx, tool, action, args, listed(), after)
        note = kept_note(args, after)
        preview["note"] = (f"{note} " if note else "") + (
            "People nearby who follow rescue bags may be told; once someone "
            "reserves, cancelling the bag emails them."
        )
        return preview
    # Two confirms with one token must not both pass the check before either
    # spends it (REUSES: mcp_owner_page_writes.tool_create_product).
    _lock_producer_updates(db, ctx.session.producer.id)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, listed(), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    offer: RescueOffer = _apply(
        ctx, token, lambda tasks: create_offer_for(db, user, validated, tasks)
    )
    return _saved(action_of(offer.item_name), offer)  # type: ignore[arg-type]


def _own_offer(ctx: Any, raw: Any) -> RescueOffer:
    try:
        offer_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError("bag_id must be an id from list_my_rescue_bags") from None
    offer = (
        ctx.db.query(RescueOffer)
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            RescueOffer.id == offer_id,
            ProducerLocation.producer_id == ctx.session.producer.id,
        )
        .first()
    )
    if offer is None:
        raise ToolInputError("No rescue bag with that id in this business.")
    return offer  # type: ignore[no-any-return]


def _cancel_bound(db: Session, offer: RescueOffer) -> dict[str, Any]:
    """Open reservations only: a bag already handed over is not cancelled
    and its buyer is not emailed (rescue_writes.cancel_whole_offer)."""
    reserved = (
        db.query(RescueOrder)
        .filter(RescueOrder.offer_id == offer.id, RescueOrder.status == "reserved")
        .count()
    )
    return {"status": offer.status, "reserved": int(reserved)}


def tool_cancel_rescue_bag(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"bag_id"})
    _require_write(ctx)
    _flag_gate()
    db: Session = ctx.db
    offer = _own_offer(ctx, arguments.get("bag_id"))
    if offer.status != "active":
        raise ToolInputError("This bag is already cancelled.")
    tool = "cancel_rescue_bag"
    args = {"bag_id": str(offer.id)}
    bound = _cancel_bound(db, offer)
    action = (
        f"Cancel the bags of {offer.date.isoformat()} "
        f"({bound['reserved']} reserved; each is emailed. Mehamakor holds no "
        "money: you return it to anyone who already paid)"
    )
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx, tool, action, args, bound, {"status": "cancelled"}, bound=bound
        )
    # Someone may reserve between the preview and her yes: the token binds
    # the count she saw, read again under the row lock.
    offer_id: UUID = offer.id  # type: ignore[assignment]
    offer = _offer_for_update(db, offer_id)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _cancel_bound(db, offer), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    cancelled: RescueOffer = _apply(
        ctx, token, lambda tasks: cancel_offer_for(db, user, offer_id, tasks)
    )
    return _saved(action, cancelled)


# ------------------------------------------------------ tool list

_WHEN = {"type": "string", "maxLength": 40}
_ID = {"type": "string", "maxLength": 40}
_SHEKELS = {"type": "number", "minimum": 0, "maximum": MAX_AGOROT / 100}

_PROPERTIES: dict[str, Any] = {
    "producer_location_id": _ID,
    "date": {"type": "string", "maxLength": 10},
    "qty_total": {"type": "integer", "minimum": 1, "maximum": RESCUE_MAX_QTY_PER_OFFER},
    "price_ils": _SHEKELS,
    "value_min_ils": _SHEKELS,
    "value_max_ils": _SHEKELS,
    "pickup_start": _WHEN,
    "pickup_end": _WHEN,
    "cancel_until": _WHEN,
    "product_id": _ID,
    "item_name": {"type": "string", "maxLength": 200},  # MEH-4443
    "item_description": {"type": "string", "maxLength": 200},
    "reason": {
        "type": "string",
        "enum": ["cancelled_order", "leftover", "made_extra"],
    },
}

RESCUE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_rescue_bags",
        "title": "My rescue bags",
        "description": (
            "Her rescue bags for today and tomorrow, at every pickup point: how "
            "many were published, how many are left, the pickup window and "
            "each bag_id. Also how buyers rated her bags so far: the average, "
            "the stars and what was in the bags, without names. Who reserved "
            "is shown only in the dashboard."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "create_rescue_bag",
        "title": "Publish rescue bags",
        "description": (
            "Publish surplus food for today or tomorrow at one pickup point "
            "(producer_location_id from list_my_locations). A surprise bag by "
            "default; give item_name, or product_id from list_my_products, for "
            "one known item. Prices in shekels; value_min_ils and value_max_ils "
            "are what the bag is worth. date is YYYY-MM-DD; times are ISO 8601 "
            "with the Israel offset (2026-12-20T18:00:00+02:00); cancel_until is "
            "before pickup_start. A photo is added in the dashboard. Preview "
            "first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_PROPERTIES, **_CONFIRM},
            "required": [
                "producer_location_id",
                "date",
                "qty_total",
                "price_ils",
                "pickup_start",
                "pickup_end",
                "cancel_until",
            ],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "cancel_rescue_bag",
        "title": "Cancel rescue bags",
        "description": (
            "Cancel one published bag offer and every open reservation on it; "
            "each person who reserved is emailed. Not after the pickup window "
            "ended. bag_id from list_my_rescue_bags. Preview first, then "
            "confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"bag_id": _ID, **_CONFIRM},
            "required": ["bag_id"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

RESCUE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_rescue_bags": tool_list_my_rescue_bags,
    "create_rescue_bag": tool_create_rescue_bag,
    "cancel_rescue_bag": tool_cancel_rescue_bag,
}
