# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner opening hours PR)
"""
Module:   mcp_owner_hours
Purpose:  Owner MCP tools for opening hours: list the places of the business
          (branch, pickup point, market stand) with their hours, and change
          the hours of one place. Preview, then confirm, like every owner
          write tool.
Touches:  producer_locations.opening_hours, only through the dashboard's own
          save (routers/producer_me_locations.update_owner_location: the same
          AI check of a live page's text and the same follow-ups) · the owner
          tools' shared write budget.
Does NOT: add, remove or move a place, or change its address, kind or which
          one is primary (the dashboard, LocationsEditor). Special hours for a
          holiday or a closed day are update_page_details (order_window).
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/producer_me_locations.py update_my_location ·
          docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026: an assistant may change texts, hours and contact
          details (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import ProducerLocation
from app.schemas.catalog import ProducerLocationUpdate
from app.routers.producer_me_locations import update_owner_location
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_page import _READ, _require
from app.services.mcp_owner_page_writes import (
    _CONFIRM,
    _WRITE,
    _apply,
    _confirm_flag,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _require_write,
    _stale,
)

_LOCATIONS_URL = "producer/dashboard/edit"
# The dashboard's field has no length cap; this keeps one tool call sane.
_HOURS_MAX = 300


def _place_hours(loc: ProducerLocation) -> dict[str, Any]:
    return {
        "location_id": str(loc.id),
        "kind": loc.kind,
        "label": loc.label,
        "city": loc.city,
        "is_primary": bool(loc.is_primary),
        "opening_hours": loc.opening_hours,
    }


def _owner_places(db: Session, producer_id: Any) -> list[ProducerLocation]:
    return (
        db.query(ProducerLocation)
        .filter(ProducerLocation.producer_id == producer_id)
        .order_by(ProducerLocation.is_primary.desc(), ProducerLocation.created_at.asc())
        .all()
    )


def tool_list_my_locations(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_locations takes no arguments")
    _require(ctx, "business:read")
    places = _owner_places(ctx.db, ctx.session.producer.id)
    return {
        "locations": [_place_hours(loc) for loc in places],
        "dashboard_url": site_url(_LOCATIONS_URL),
    }


def _own_place(ctx: Any, raw: Any, lock: bool = False) -> ProducerLocation:
    try:
        location_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError(
            "location_id must be an id from list_my_locations"
        ) from None
    query = ctx.db.query(ProducerLocation).filter(
        ProducerLocation.id == location_id,
        ProducerLocation.producer_id == ctx.session.producer.id,
    )
    loc = (query.with_for_update() if lock else query).first()
    if loc is None:
        raise ToolInputError("No place with that id in this business.")
    return loc  # type: ignore[no-any-return]


def _new_hours(arguments: dict[str, Any]) -> str | None:
    clear = arguments.get("clear") is True
    if "opening_hours" in arguments and clear:
        raise ToolInputError("Give opening_hours or clear, not both.")
    if clear:
        return None
    hours = arguments.get("opening_hours")
    if not isinstance(hours, str) or not hours.strip():
        raise ToolInputError(
            "opening_hours must be text; to remove them, send clear=true"
        )
    return hours.strip()


def tool_update_opening_hours(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"location_id", "opening_hours", "clear"})
    _require_write(ctx)
    hours = _new_hours(arguments)
    db: Session = ctx.db
    loc = _own_place(ctx, arguments.get("location_id"))
    tool = "update_opening_hours"
    args = {"location_id": str(loc.id), "opening_hours": hours}
    where = loc.label or loc.city or loc.kind
    action = f"Change the opening hours of «{where}»"
    if not _confirm_flag(arguments):
        before = {"opening_hours": loc.opening_hours}
        return _page_preview(
            ctx,
            tool,
            action,
            args,
            before,
            {"opening_hours": hours},
            bound=_place_hours(loc),
        )
    # The token binds the place as she saw it: hours changed in the dashboard
    # since the preview are not overwritten on an old yes.
    loc = _own_place(ctx, loc.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _place_hours(loc), token):
        db.rollback()
        raise _stale()
    data = ProducerLocationUpdate(opening_hours=hours)
    place_id = UUID(args["location_id"])
    user = ctx.session.user
    saved = _apply(
        ctx, token, lambda tasks: update_owner_location(db, user, place_id, data, tasks)
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "location": _place_hours(saved),
        "dashboard_url": site_url(_LOCATIONS_URL),
    }


HOURS_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_locations",
        "title": "My places and their hours",
        "description": (
            "The places of her business (branch, pickup point, market stand) "
            "with each one's opening hours and its location_id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "update_opening_hours",
        "title": "Change opening hours",
        "description": (
            "Change the regular opening hours of one place (location_id from "
            "list_my_locations), written the way she writes them, e.g. "
            "'Sun-Thu 09:00-18:00, Fri 09:00-13:00' or in Hebrew. clear=true "
            "removes them. For a holiday or a one-off closed day use "
            "update_page_details instead. Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "location_id": {"type": "string", "maxLength": 40},
                "opening_hours": {"type": "string", "maxLength": _HOURS_MAX},
                "clear": {"type": "boolean"},
                **_CONFIRM,
            },
            "required": ["location_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

HOURS_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_locations": tool_list_my_locations,
    "update_opening_hours": tool_update_opening_hours,
}
