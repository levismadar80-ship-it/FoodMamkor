# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner group-buy tools PR)
"""
Module:   mcp_owner_group_buys
Purpose:  Owner MCP tools for the business's group buys: list them, open one,
          and cancel one or mark it handed over. Writes are preview, then
          confirm, like every owner write tool.
Touches:  group_buys, only through the dashboard's own paths
          (services/group_buy_writes.create_group_buy_for / change_group_buy_status:
          the same caps, AI check of the text, follower alerts, participant
          emails and refunds) · the owner tools' shared write budget.
Does NOT: edit a group buy after it opened (the dashboard has no edit
          either: participants joined on its terms), set price tiers, a bulk
          price or a pickup branch (dashboard), or touch events, workshops or
          rescue bags.
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/group_buys.py create_group_buy / update_group_buy_status ·
          docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable
from uuid import UUID

from sqlalchemy.orm import Session, selectinload

from app.models.models import GroupBuy
from app.services.group_buy_state import OWNER_TRANSITIONS
from app.services.group_buy_writes import (
    change_group_buy_status,
    create_group_buy_for,
)
from app.services.group_buy_views import _enrich
from app.schemas.group_buys_requests import GroupBuyCreate
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_confirm_token import dry_run, kept_note
from app.services.mcp_owner_page import _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _http_message
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale
from app.services.producer_me_writes import _lock_producer_updates
from app.constants import GROUP_BUY_LIVE_STATUSES

_GROUP_BUYS_URL = "producer/dashboard/group-buys"
_SHOWN = (
    "title",
    "product_name",
    "unit",
    "price_per_unit_regular",
    "price_per_unit_group",
    "min_participants",
    "max_participants",
    "max_units",
    "deadline",
    "city",
    "status",
    "commits_count",
    "outside_participants",
    "units_left",
    "pickup_starts_at",
    "pickup_ends_at",
)
_INPUT = (
    "title",
    "description",
    "product_name",
    "unit",
    "price_per_unit_regular",
    "price_per_unit_group",
    "min_participants",
    "max_participants",
    "max_units",
    "deadline",
    "city",
    "fulfillment_note",
    "pickup_note",
    "delivery_note",
    "pickup_starts_at",
    "pickup_ends_at",
    "allergens",
)


def _group_buy_view(gb: GroupBuy) -> dict[str, Any]:
    enriched = _enrich(gb)
    view: dict[str, Any] = {"group_buy_id": str(gb.id)}
    for key in _SHOWN:
        value = enriched.get(key)
        isoformat = getattr(value, "isoformat", None)
        view[key] = isoformat() if callable(isoformat) else value
    for key in ("price_per_unit_regular", "price_per_unit_group"):
        if view[key] is not None:
            view[key] = float(view[key])
    # MEH-4821: what a unit costs now. A group with a price by units, or one
    # that closed at a final price, is no longer at price_per_unit_group.
    view["price_per_unit_now"] = float(enriched["current_unit_price"])
    view["units_total"] = sum(c.quantity or 0 for c in gb.commits)
    view["outside_units"] = gb.outside_units or 0
    view["url"] = site_url(f"group-buys/{gb.id}")
    return view


def tool_list_my_group_buys(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_group_buys takes no arguments")
    _require(ctx, "business:read")
    rows = (
        ctx.db.query(GroupBuy)
        .options(selectinload(GroupBuy.commits), selectinload(GroupBuy.producer))
        .filter(GroupBuy.producer_id == ctx.session.producer.id)
        .order_by(GroupBuy.created_at.desc())
        .limit(100)
        .all()
    )
    return {
        "group_buys": [_group_buy_view(gb) for gb in rows],
        "dashboard_url": site_url(_GROUP_BUYS_URL),
    }


def _own_group_buy(ctx: Any, raw: Any, lock: bool = False) -> GroupBuy:
    try:
        group_buy_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError(
            "group_buy_id must be an id from list_my_group_buys"
        ) from None
    query = ctx.db.query(GroupBuy).filter(
        GroupBuy.id == group_buy_id, GroupBuy.producer_id == ctx.session.producer.id
    )
    if lock:
        # Re-read under the lock: the row and its commits were loaded earlier
        # in this confirm, and without populate_existing SQLAlchemy keeps the
        # old values (the REST route reads fresh under its lock, MEH-2489).
        query = (
            query.options(selectinload(GroupBuy.commits))
            .populate_existing()
            .with_for_update()
        )
    gb = query.first()
    if gb is None:
        raise ToolInputError("No group buy with that id in this business.")
    return gb  # type: ignore[no-any-return]


def _require_verified(user: Any) -> None:
    """The dashboard's gate for opening and for closing a group buy
    (routers/group_buys.py require_verified_producer), as a tool error."""
    if not user.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then she can open, cancel or close a group buy."
        )


def _gb_saved(action: str, gb: GroupBuy) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "group_buy": _group_buy_view(gb),
        "dashboard_url": site_url(_GROUP_BUYS_URL),
    }


_PRICES = ("price_per_unit_regular", "price_per_unit_group")


def _group_as_saved(gb: GroupBuy) -> dict[str, Any]:
    """What the save fills in or rounds: the page's town when none was given,
    and a price to the agora."""
    return {"city": gb.city, **{k: str(getattr(gb, k)) for k in _PRICES}}


def tool_create_group_buy(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(_INPUT))
    _require_write(ctx)
    user = ctx.session.user
    _require_verified(user)
    data = {key: arguments[key] for key in _INPUT if key in arguments}
    validated: GroupBuyCreate = _page_validated(GroupBuyCreate, data)
    dumped = validated.model_dump(mode="json", exclude_unset=True)
    args = {key: value for key, value in dumped.items() if key in _INPUT}
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "create_group_buy"
    action = (
        f"Open the group buy «{validated.title}» on her page, until "
        f"{validated.deadline.isoformat()}"
    )

    def running() -> int:
        return int(
            db.query(GroupBuy)
            .filter(
                GroupBuy.producer_id == producer.id,
                GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
            )
            .count()
        )

    if not _confirm_flag(arguments):
        kept = dry_run(
            db,
            lambda tasks: create_group_buy_for(
                db,
                producer,
                validated,
                actor=user,
                background_tasks=tasks,
                dry_run=True,
            ),
            _group_as_saved,
            _http_message,
        )
        after = {**args, **{k: kept[k] for k in ("city", *_PRICES) if kept[k]}}
        preview = _page_preview(ctx, tool, action, args, {"running": running()}, after)
        note = kept_note(args, after)
        preview["note"] = (f"{note} " if note else "") + (
            "Once people join, the terms cannot change; she can only cancel "
            "it, and they are emailed. Mehamakor holds no money: if anyone "
            "already paid, she returns it to them directly."
        )
        return preview
    # Two confirms with one token must not both pass the check before either
    # spends it: the owner-save lock holds the second until the first commits
    # (REUSES: mcp_owner_page_writes.tool_create_product).
    _lock_producer_updates(db, producer.id)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, {"running": running()}, token):
        db.rollback()
        raise _stale()
    gb: GroupBuy = _apply(
        ctx,
        token,
        lambda tasks: create_group_buy_for(
            db, producer, validated, actor=user, background_tasks=tasks
        ),
        attempts=(tool, "10/hour"),
    )
    return _gb_saved(action, gb)


_ACTIONS = {
    "cancelled": (
        "Cancel the group buy «{title}» ({n} joined; each is emailed. "
        "Mehamakor holds no money: you return it to anyone who already paid)"
    ),
    "fulfilled": "Mark the group buy «{title}» as handed over ({n} joined)",
}


def _status_bound(gb: GroupBuy) -> dict[str, Any]:
    return {"status": gb.status, "joined": len(gb.commits)}


def tool_set_group_buy_status(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"group_buy_id", "status"})
    _require_write(ctx)
    _require_verified(ctx.session.user)
    db: Session = ctx.db
    gb = _own_group_buy(ctx, arguments.get("group_buy_id"))
    status = arguments.get("status")
    if status not in _ACTIONS:
        raise ToolInputError("status must be cancelled or fulfilled")
    if (str(gb.status), status) not in OWNER_TRANSITIONS:
        raise ToolInputError(
            f"A group buy that is {gb.status} cannot become {status}. An open "
            "one can be cancelled; a funded one can be cancelled or handed over."
        )
    tool = "set_group_buy_status"
    args = {"group_buy_id": str(gb.id), "status": status}
    action = _ACTIONS[status].format(title=gb.title, n=len(gb.commits))
    if not _confirm_flag(arguments):
        return _page_preview(
            ctx,
            tool,
            action,
            args,
            {"status": gb.status},
            {"status": status},
            bound=_status_bound(gb),
        )
    # A participant may join between the preview and her yes (open → funded):
    # the token binds the status and the count she saw, under the row lock.
    gb = _own_group_buy(ctx, gb.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _status_bound(gb), token):
        db.rollback()
        raise _stale()
    seen, user_id = str(gb.status), ctx.session.user.id
    _apply(
        ctx,
        token,
        lambda tasks: change_group_buy_status(
            db,
            gb,
            status,
            seen,
            by="owner",
            actor_id=user_id,
            background_tasks=tasks,
        ),
    )
    return _gb_saved(action, gb)


# ------------------------------------------------------ tool list

_TEXT = {"type": "string", "maxLength": 1000}
_WHEN = {"type": "string", "maxLength": 40}
_PRICE = {"type": "number", "minimum": 0.01, "maximum": 100000}
_PEOPLE = {"type": "integer", "minimum": 2, "maximum": 100000}

_PROPERTIES: dict[str, Any] = {
    "title": {"type": "string", "maxLength": 200},
    "description": {"type": "string", "maxLength": 5000},
    "product_name": {"type": "string", "maxLength": 200},
    "unit": {"type": "string", "maxLength": 50},
    "price_per_unit_regular": _PRICE,
    "price_per_unit_group": _PRICE,
    "min_participants": _PEOPLE,
    "max_participants": _PEOPLE,
    "max_units": {"type": "integer", "minimum": 1, "maximum": 100000},
    "deadline": _WHEN,
    "city": {"type": "string", "maxLength": 100},
    "fulfillment_note": _TEXT,
    "pickup_note": _TEXT,
    "delivery_note": _TEXT,
    "pickup_starts_at": _WHEN,
    "pickup_ends_at": _WHEN,
    "allergens": {
        "type": "array",
        "maxItems": 20,
        "items": {"type": "string", "maxLength": 40},
    },
}

GROUP_BUY_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_group_buys",
        "title": "My group buys",
        "description": (
            "Her business's group buys, newest first, every status, with how "
            "many joined, how many units were ordered and each group_buy_id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "create_group_buy",
        "title": "Open a group buy",
        "description": (
            "Open a group buy on her page: one product at a group price lower "
            "than the regular one, if at least min_participants join by the "
            "deadline. Prices in shekels per unit. Give pickup_note or "
            "delivery_note (or both): how people get it. Times are ISO 8601 with the "
            "Israel offset (2026-12-20T18:00:00+02:00); the pickup window, if "
            "given, starts after the deadline. Followers are told. Price tiers, "
            "a bulk price and a pickup branch are set in the dashboard. Preview "
            "first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_PROPERTIES, **_CONFIRM},
            "required": [
                "title",
                "product_name",
                "price_per_unit_regular",
                "price_per_unit_group",
                "min_participants",
                "deadline",
            ],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "set_group_buy_status",
        "title": "Cancel a group buy or mark it handed over",
        "description": (
            "cancelled: cancel an open or funded group buy; everyone who joined "
            "is emailed. Mehamakor holds no money: the business itself returns "
            "it to anyone who already paid. fulfilled: a funded "
            "group buy was handed over. group_buy_id from list_my_group_buys. "
            "Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "group_buy_id": {"type": "string", "maxLength": 40},
                "status": {"type": "string", "enum": list(_ACTIONS)},
                **_CONFIRM,
            },
            "required": ["group_buy_id", "status"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

GROUP_BUY_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_group_buys": tool_list_my_group_buys,
    "create_group_buy": tool_create_group_buy,
    "set_group_buy_status": tool_set_group_buy_status,
}
