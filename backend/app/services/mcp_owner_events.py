# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner events tools PR)
"""
Module:   mcp_owner_events
Purpose:  Owner MCP tools for the business's events (a market day, a
          harvest, a tasting): list them, add one, and change or cancel one.
          Writes are preview, then confirm, like every owner write tool.
Touches:  events, only through the dashboard's own paths
          (routers/events.create_event_for / update_event_row: the same
          rules, caps, AI check of the text, follower alerts and sign-up
          notices) · the owner tools' shared write budget.
Does NOT: set or change an event's photo (photos stay in the dashboard,
          Sapir 13/12), delete an event (cancel is is_active=false; delete
          stays in the dashboard), or touch workshops (experiences), group
          buys or rescue bags.
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/events.py create_event / update_event · docs/MCP.md
          «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable, cast
from uuid import UUID

from sqlalchemy.orm import Session

from app.models import Event
from app.services.event_writes import (
    _check_owner_text,
    create_event_for,
    update_event_row,
)
from app.services.event_views import _serialize_many
from app.schemas.events import EventCreate, EventUpdate
from app.services.mcp_admin_draft_sections import _EVENT_PROPS
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_confirm_token import dry_run, kept_note
from app.services.mcp_owner_page import _READ, _require

# One line per few names: the same list as a block is a clone of
# mcp_owner_order_settings.py for clone-ratchet.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply, _clear_list
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _http_message
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale

if TYPE_CHECKING:  # it imports this module
    from app.services.mcp_owner_tools import OwnerContext

_EVENTS_URL = "producer/dashboard/events"
# The fields an assistant may write. No image_url: photos stay in the
# dashboard (Sapir 13/12).
_FIELDS = tuple(_EVENT_PROPS)  # the same fields as the admin's draft events
_ON_EDIT_ONLY = ("participants_count", "is_active")
_CLEARABLE = (
    "description",
    "event_time",
    "end_time",
    "location",
    "max_participants",
    "registration_url",
)
_VIEW = (
    "id",
    *_FIELDS,
    "registered_count",
    "participants_count",
    "spots_left",
    "is_active",
)
_TALLIES = ("registered_count", "participants_count", "spots_left")


def _event_views(db: Session, events: list[Event]) -> list[dict[str, Any]]:
    out = []
    for item in _serialize_many(db, events):
        dumped = item.model_dump(mode="json")
        view = {key: dumped.get(key) for key in _VIEW}
        view["event_id"] = view.pop("id")
        view["url"] = site_url(f"events/{view['event_id']}")
        out.append(view)
    return out


def tool_list_my_events(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_events takes no arguments")
    _require(ctx, "business:read")
    events = (
        ctx.db.query(Event)
        .filter(Event.producer_id == ctx.session.producer.id)
        .order_by(Event.event_date.desc(), Event.event_time.desc())
        .limit(100)
        .all()
    )
    return {
        "events": _event_views(ctx.db, events),
        "dashboard_url": site_url(_EVENTS_URL),
    }


def _own_event(ctx: OwnerContext, raw: Any, lock: bool = False) -> Event:
    try:
        event_id = UUID(str(raw))
    except ValueError:
        raise ToolInputError("event_id must be an id from list_my_events") from None
    query = ctx.db.query(Event).filter(
        Event.id == event_id, Event.producer_id == ctx.session.producer.id
    )
    event = (query.populate_existing().with_for_update() if lock else query).first()
    if event is None:
        raise ToolInputError("No event with that id in this business.")
    return event


def _event_fields(arguments: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    data = {key: arguments[key] for key in keys if key in arguments}
    for key in _clear_list(arguments, _CLEARABLE):
        data[key] = None
    return data


def _bound(view: dict[str, Any]) -> dict[str, Any]:
    """What the token binds: the event as she saw it, minus the sign-up
    tallies, which move on their own between the preview and her yes."""
    return {k: v for k, v in view.items() if k not in _TALLIES}


def _event_saved(action: str, view: dict[str, Any]) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "event": view,
        "dashboard_url": site_url(_EVENTS_URL),
    }


def tool_update_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"event_id", *_FIELDS, *_ON_EDIT_ONLY, "clear"})
    _require_write(ctx)
    db: Session = ctx.db
    event = _own_event(ctx, arguments.get("event_id"))
    data = _event_fields(arguments, (*_FIELDS, *_ON_EDIT_ONLY))
    if not data:
        raise ToolInputError("Nothing to change: give at least one field.")
    validated: EventUpdate = _page_validated(EventUpdate, data)
    changes = validated.model_dump(mode="json", exclude_unset=True)
    tool = "update_event"
    args = {"event_id": str(event.id), **changes}
    action = f"Change the event «{event.title}»"
    if changes.get("is_active") is False:
        action = f"Cancel the event «{event.title}» (people signed up are told)"
    current = _event_views(db, [event])[0]
    if not _confirm_flag(arguments):
        row = dry_run(
            db,
            lambda tasks: update_event_row(
                db,
                event,
                validated,
                actor=ctx.session.user,
                background_tasks=tasks,
                dry_run=True,
            ),
            lambda _: _event_views(db, [event])[0],
            _http_message,
        )
        # Not only what was sent: «none» as the sign-up also clears the stored
        # cap and link, and she sees that before she says yes.
        shown = [
            k
            for k in (*_FIELDS, *_ON_EDIT_ONLY)
            if k in changes or row[k] != current[k]
        ]
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            {k: current[k] for k in shown},
            {k: row[k] for k in shown},
            bound=_bound(current),
        )
        note = kept_note(changes, row)
        return {**preview, "note": note} if note else preview
    # The token binds the event as she saw it: an edit in the dashboard since
    # the preview is not overwritten on an old yes.
    event = _own_event(ctx, event.id, lock=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _bound(_event_views(db, [event])[0]), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user

    def save(tasks: Any) -> Any:
        _check_owner_text(tasks, db, user, event, changes)
        return update_event_row(
            db, event, validated, actor=user, background_tasks=tasks
        )

    _apply(ctx, token, save)
    return _event_saved(action, _event_views(db, [event])[0])


def tool_create_event(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {*_FIELDS, "repeat_weekly_until"})
    _require_write(ctx)
    user = ctx.session.user
    if not user.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then events can be added."
        )
    validated: EventCreate = _page_validated(
        EventCreate, _event_fields(arguments, (*_FIELDS, "repeat_weekly_until"))
    )
    args = validated.model_dump(mode="json", exclude_unset=True)
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "create_event"
    action = f"Add the event «{validated.title}» to her page (no photo)"
    if validated.repeat_weekly_until:
        action += ", once a week until " + str(validated.repeat_weekly_until)

    def count() -> int:
        return int(db.query(Event).filter(Event.producer_id == producer.id).count())

    if not _confirm_flag(arguments):
        row = dry_run(
            db,
            lambda tasks: create_event_for(
                db,
                producer.id,
                validated,
                actor=user,
                background_tasks=tasks,
                dry_run=True,
            ),
            lambda out: out.model_dump(mode="json"),
            _http_message,
        )
        after = {k: row.get(k, args[k]) for k in args}
        preview = _page_preview(ctx, tool, action, args, {"events": count()}, after)
        note = kept_note(args, after)
        return {**preview, "note": note} if note else preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, {"events": count()}, token):
        db.rollback()
        raise _stale()

    def save(tasks: Any) -> Any:
        _check_owner_text(tasks, db, user, None, args)
        return create_event_for(
            db, producer.id, validated, actor=user, background_tasks=tasks
        )

    created = _apply(ctx, token, save, attempts=(tool, "30/hour"))
    saved = cast(Event, db.get(Event, created.id))
    view = _event_views(db, [saved])[0]
    result = _event_saved(action, view)
    result["created_count"] = created.repeat_count
    result["photo_hint"] = (
        "Add a photo in the dashboard: events without one look empty."
    )
    return result


# ------------------------------------------------------ tool list

# REUSES: services/mcp_admin_draft_sections.py _EVENT_PROPS (the admin's
# draft-page event fields); only the sign-up method reads differently here.
_PROPERTIES: dict[str, Any] = {
    **_EVENT_PROPS,
    "registration_method": {
        "type": "string",
        "enum": ["site_form", "whatsapp", "phone", "external_url", "none"],
    },
}
_HOW = (
    " Dates are YYYY-MM-DD, times HH:MM (Israel). price is whole shekels, "
    "0 is free. registration_method: site_form (sign-up on the site), "
    "whatsapp, phone, external_url (with registration_url) or none."
)

EVENT_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_events",
        "title": "My events",
        "description": (
            "Her business's events, newest date first, cancelled ones "
            "included, with how many signed up and each one's event_id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "create_event",
        "title": "Add an event",
        "description": (
            "Add an event to her page: a market day, harvest, tasting or other "
            "(category in Hebrew: שוק, קטיף, טעימות, אחר). repeat_weekly_until "
            "adds the same event every week up to that date. Followers are told "
            "about a new event. No photo here; she adds one in the dashboard."
            + _HOW
            + " Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                **_PROPERTIES,
                "repeat_weekly_until": _EVENT_PROPS["event_date"],
                **_CONFIRM,
            },
            "required": ["title", "event_date", "city", "category"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "update_event",
        "title": "Change or cancel an event",
        "description": (
            "Change one of her events (event_id from list_my_events): send only "
            "the fields that change. is_active=false cancels it and tells the "
            "people who signed up; true brings it back. participants_count is her "
            "own count of people who signed up off the site (WhatsApp, phone); "
            "it takes places from max_participants. clear lists fields to "
            "empty." + _HOW + " Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "event_id": {"type": "string", "maxLength": 40},
                **_PROPERTIES,
                "participants_count": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": 10000,
                },
                "is_active": {"type": "boolean"},
                "clear": {
                    "type": "array",
                    "maxItems": len(_CLEARABLE),
                    "items": {"type": "string", "enum": list(_CLEARABLE)},
                },
                **_CONFIRM,
            },
            "required": ["event_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

EVENT_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_events": tool_list_my_events,
    "create_event": tool_create_event,
    "update_event": tool_update_event,
}
