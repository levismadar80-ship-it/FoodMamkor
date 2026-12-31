# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner workshops tools PR)
"""
Module:   mcp_owner_workshops
Purpose:  Owner MCP tools for the business's workshops (experiences): list
          them with their review status, add one, and change, reschedule or
          cancel one. Writes are preview, then confirm, like every owner
          write tool.
Touches:  experiences, only through the dashboard's own paths
          (routers/experiences.submit_experience_for / update_experience_row:
          the same AI review, caps, paid-sign-up rule, sign-up notices and
          the same send-back-to-review of a changed text) · the owner tools'
          shared write budget.
Does NOT: set a photo or the home address (both stay in the dashboard, Sapir
          13/12), change a course's meetings, or delete a workshop (cancel
          is is_active=false). Events are mcp_owner_events.
Related:  services/mcp_owner_page_writes.py (preview, token, budget) ·
          routers/experiences.py submit_experience / update_experience ·
          docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any, Callable
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.allergens import ALLERGEN_CODES
from app.models import Experience
from app.services.experience_writes import (
    _NON_CONTENT_FIELDS,
    _REVIEWED_FIELDS,
    people_cancelled_by,
    submit_experience_for,
    update_experience_row,
)
from app.services.experience_views import _serialize_detail
from app.schemas.experiences import (
    EXPERIENCE_CATEGORIES,
    ExperienceCreate,
    ExperienceUpdate,
)
from app.services import experience_sessions as sessions_svc
from app.services.producer_me_writes import _lock_producer_updates
from app.services.registrations import registered_counts
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_confirm_token import dry_run, kept_note
from app.services.mcp_owner_page import _READ, _require
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply, _clear_list
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _http_message
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok, _stale
from app.services.mcp_owner_page_writes import _page_validated, _require_write

if TYPE_CHECKING:  # it imports this module
    from app.services.mcp_owner_tools import OwnerContext

_WORKSHOPS_URL = "producer/dashboard/experiences"
# What an assistant may write. No image_url and no address/lat/lng: the photo
# and the home address stay in the dashboard (Sapir 13/12).
_EDITABLE = (
    "title",
    "description",
    "category",
    "event_date",
    "event_time",
    "by_arrangement",
    "duration_minutes",
    "city",
    "max_participants",
    "min_participants",
    "price_per_person",
    "price_on_request",
    "requirements",
    "included",
    "allergens",
    "recurring_schedule",
    "sessions",
    "registration_method",
    "registration_url",
)
_ON_EDIT_ONLY = ("participants_count", "is_active")
_ON_CREATE_ONLY = ("location_type", "is_recurring")
_EMPTYABLE = (
    "event_date",
    "event_time",
    "duration_minutes",
    "max_participants",
    "min_participants",
    "price_per_person",
    "requirements",
    "included",
    "allergens",
    "recurring_schedule",
    "registration_url",
)
_SHOWN = (
    "title",
    "status",
    "description",
    "category",
    "event_date",
    "event_time",
    "by_arrangement",
    "duration_minutes",
    "city",
    "max_participants",
    "min_participants",
    "participants_count",
    "registered_count",
    "spots_left",
    "sessions",
    "price_per_person",
    "price_on_request",
    "requirements",
    "included",
    "allergens",
    "is_recurring",
    "recurring_schedule",
    "registration_method",
    "registration_url",
    "is_active",
    "admin_feedback",
)
_TALLIES = ("participants_count", "registered_count", "spots_left", "sessions")


def _workshop_view(ex: Experience, registered: int | None = None) -> dict[str, Any]:
    detail = _serialize_detail(ex, registered)
    out: dict[str, Any] = {"workshop_id": str(ex.id)}
    for key in _SHOWN:
        value = detail.get(key)
        out[key] = (
            value
            if value is None or isinstance(value, (bool, int, str))
            else _json_safe(value)
        )
    out["url"] = site_url(f"experiences/{ex.id}")
    return out


def _json_safe(value: Any) -> Any:
    """JSON-safe copy of a value from the dashboard's serializer (dates,
    times, Decimal prices, the sessions list)."""
    if isinstance(value, list):
        return [_json_safe(v) for v in value]
    if isinstance(value, dict):
        return {k: _json_safe(v) for k, v in value.items()}
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if value is None or isinstance(value, (bool, int, str)):
        return value
    return float(value)


def tool_list_my_workshops(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_workshops takes no arguments")
    _require(ctx, "business:read")
    rows = (
        ctx.db.query(Experience)
        .filter(Experience.host_user_id == ctx.session.user.id)
        .order_by(Experience.created_at.desc())
        .limit(100)
        .all()
    )
    counts = registered_counts(ctx.db, experience_ids=[ex.id for ex in rows])
    return {
        "workshops": [_workshop_view(ex, counts.get(ex.id, 0)) for ex in rows],
        "dashboard_url": site_url(_WORKSHOPS_URL),
    }


def _mine(ctx: OwnerContext, raw: Any, *, for_update: bool = False) -> Experience:
    try:
        wanted = UUID(str(raw))
    except ValueError:
        raise ToolInputError(
            "workshop_id must be an id from list_my_workshops"
        ) from None
    rows = ctx.db.query(Experience).filter(
        Experience.id == wanted, Experience.host_user_id == ctx.session.user.id
    )
    # Locked on the save, as the dashboard locks a dates edit (MEH-3441), and
    # read again under the lock, or the stale check compares old values.
    found = (rows.populate_existing().with_for_update() if for_update else rows).first()
    if found is None:
        raise ToolInputError("No workshop with that id in this business.")
    return found


def _workshop_input(arguments: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    picked = {key: arguments[key] for key in keys if key in arguments}
    picked.update(dict.fromkeys(_clear_list(arguments, _EMPTYABLE)))
    return picked


def _review_note(ex: Experience, changes: dict[str, Any]) -> str | None:
    if ex.status == "approved":
        # The save's own list: a price or an allergen does not take a page down.
        if not any(k in _REVIEWED_FIELDS for k in changes):
            return None
        return (
            "This changes the workshop's text or details, so Mehamakor checks "
            "it again. If the automatic check approves it, it stays on the "
            "site; otherwise it is off the site until Mehamakor approves it."
        )
    content = [k for k in changes if k not in _NON_CONTENT_FIELDS]
    if not content or ex.status not in ("changes_requested", "rejected"):
        return None
    return "This sends the workshop back to Mehamakor for review."


def _refuse_uncounted_tally(ex: Experience, asked: dict[str, Any]) -> None:
    """MEH-4799: the save refuses it too; said here, before she approves a
    preview that cannot be applied."""
    try:
        sessions_svc.refuse_uncounted_tally(ex, asked)
    except HTTPException:
        raise ToolInputError(
            "This workshop has dates and each one has its own places: send "
            "the count as participants_count inside sessions, for every date "
            "it belongs to (list all the upcoming dates)."
        ) from None


def tool_update_workshop(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    allowed = (*_EDITABLE, *_ON_EDIT_ONLY)
    _known_page_args(arguments, {"workshop_id", *allowed, "clear"})
    _require_write(ctx)
    db: Session = ctx.db
    ex = _mine(ctx, arguments.get("workshop_id"))
    picked = _workshop_input(arguments, allowed)
    if not picked:
        raise ToolInputError("Nothing to change: give at least one field.")
    edit: ExperienceUpdate = _page_validated(ExperienceUpdate, picked)
    asked = edit.model_dump(exclude_unset=True)
    _refuse_uncounted_tally(ex, asked)
    changes = _json_safe(asked)
    name = "update_workshop"
    args = {"workshop_id": str(ex.id), **changes}
    what = f"Change the workshop «{ex.title}»"
    if changes.get("is_active") is False:
        what = f"Cancel the workshop «{ex.title}» (people signed up are told)"
    cancels = people_cancelled_by(db, ex, edit)
    if cancels and changes.get("is_active") is not False:  # that tells everyone
        what += f" (people whose sign-up this cancels, each told by email: {cancels})"
    seen = _workshop_view(ex)
    # Bound: the workshop as she saw it, minus the tallies that move by
    # themselves between the preview and her yes. The people this cancels are
    # bound: one more of them, and she is shown the new number first.
    tied = {k: v for k, v in seen.items() if k not in _TALLIES}
    tied["cancels_people"] = cancels
    # The preview says the number, so its dry run is not asked for it again.
    edit.cancels_people = cancels
    if not _confirm_flag(arguments):
        row = dry_run(
            db,
            lambda tasks: update_experience_row(
                db,
                ex,
                edit,
                actor=ctx.session.user,
                background_tasks=tasks,
                dry_run=True,
            ),
            lambda _: _workshop_view(ex),
            _http_message,
        )
        # Not only what was sent: a save may empty a field beside it.
        keys = [k for k in allowed if k in changes or row[k] != seen[k]]
        shown = _page_preview(
            ctx,
            name,
            what,
            args,
            {k: seen[k] for k in keys},
            {k: row[k] for k in keys},
            bound=tied,
        )
        notes = (_review_note(ex, changes), kept_note(changes, row))
        note = " ".join(n for n in notes if n)
        if note:
            shown["note"] = note
        return shown
    ex = _mine(ctx, ex.id, for_update=True)
    token = arguments.get("confirm_token")
    now = {k: v for k, v in _workshop_view(ex).items() if k not in _TALLIES}
    now["cancels_people"] = cancels = people_cancelled_by(db, ex, edit)
    if not _page_token_ok(ctx, name, args, now, token):
        db.rollback()
        raise _stale()
    edit.cancels_people = cancels
    actor = ctx.session.user
    _apply(
        ctx,
        token,
        lambda tasks: update_experience_row(
            db, ex, edit, actor=actor, background_tasks=tasks
        ),
        attempts=(name, "60/hour"),
    )
    return {
        "preview": False,
        "applied": True,
        "action": what,
        "workshop": _workshop_view(ex),
        "dashboard_url": site_url(_WORKSHOPS_URL),
    }


def tool_create_workshop(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    allowed = (*_EDITABLE, *_ON_CREATE_ONLY)
    _known_page_args(arguments, set(allowed))
    _require_write(ctx)
    host = ctx.session.user
    if not host.email_verified:
        raise ToolInputError(
            "Her email address is not verified yet; she verifies it from the "
            "dashboard, then workshops can be added."
        )
    new: ExperienceCreate = _page_validated(
        ExperienceCreate, {k: arguments[k] for k in allowed if k in arguments}
    )
    args = _json_safe(new.model_dump(exclude_unset=True))
    db: Session = ctx.db
    name = "create_workshop"
    what = f"Add the workshop «{new.title}» (no photo)"

    def held() -> dict[str, int]:
        mine = db.query(Experience).filter(Experience.host_user_id == host.id)
        return {"workshops": int(mine.count())}

    if not _confirm_flag(arguments):
        after = dry_run(
            db,
            lambda tasks: submit_experience_for(
                db, host, new, actor=host, background_tasks=tasks, dry_run=True
            ),
            lambda out: {k: _json_safe(out.get(k)) for k in args},
            _http_message,
        )
        shown = _page_preview(ctx, name, what, args, held(), after)
        note = kept_note(args, after)
        shown["note"] = (f"{note} " if note else "") + (
            "Mehamakor checks a new workshop before it goes up. If the "
            "automatic check approves it, it is on the site at once; "
            "otherwise it waits for Mehamakor."
        )
        return shown
    # Two confirms with one token must not both pass the check before either
    # spends it (as in create_product and create_recipe).
    _lock_producer_updates(db, ctx.session.producer.id)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, name, args, held(), token):
        db.rollback()
        raise _stale()
    made = _apply(
        ctx,
        token,
        lambda tasks: submit_experience_for(
            db, host, new, actor=host, background_tasks=tasks
        ),
        attempts=(name, "10/hour"),
    )
    row = db.get(Experience, made["id"])
    return {
        "preview": False,
        "applied": True,
        "action": what,
        "workshop": _workshop_view(row) if row is not None else None,
        "photo_hint": "Add a photo in the dashboard: workshops without one look empty.",
        "dashboard_url": site_url(_WORKSHOPS_URL),
    }


# ------------------------------------------------------ tool list

_HHMM = {
    "type": "string",
    "maxLength": 8,
    "pattern": "^[0-2][0-9]:[0-5][0-9](:[0-5][0-9])?$",
}
_YMD = {"type": "string", "format": "date", "maxLength": 10}
_FIELD_SCHEMAS: dict[str, Any] = {
    "title": {"type": "string", "minLength": 4, "maxLength": 300},
    "description": {"type": "string", "minLength": 20, "maxLength": 5000},
    "category": {"type": "string", "enum": sorted(EXPERIENCE_CATEGORIES)},
    "event_date": _YMD,
    "event_time": _HHMM,
    "by_arrangement": {"type": "boolean"},
    "duration_minutes": {"type": "integer", "minimum": 15, "maximum": 1440},
    "city": {"type": "string", "maxLength": 100},
    "max_participants": {"type": "integer", "minimum": 1, "maximum": 500},
    "min_participants": {"type": "integer", "minimum": 1, "maximum": 500},
    "price_per_person": {"type": "number", "minimum": 0, "maximum": 100000},
    "price_on_request": {"type": "boolean"},
    "requirements": {"type": "string", "maxLength": 1000},
    "included": {"type": "string", "maxLength": 1000},
    "allergens": {
        "type": "array",
        "maxItems": 20,
        "items": {"type": "string", "enum": list(ALLERGEN_CODES)},
    },
    "recurring_schedule": {"type": "string", "maxLength": 300},
    "sessions": {
        "type": "array",
        "maxItems": 12,
        "items": {
            "type": "object",
            "properties": {
                "date": _YMD,
                "time": _HHMM,
                "participants_count": {"type": "integer", "minimum": 0, "maximum": 500},
            },
            "required": ["date", "time"],
            "additionalProperties": False,
        },
    },
    "registration_method": {
        "type": "string",
        "enum": ["site_form", "whatsapp", "phone", "external_url"],
    },
    "registration_url": {"type": "string", "maxLength": 500},
}
_HOW_TO = (
    " Dates are YYYY-MM-DD, times HH:MM (Israel). price_per_person is in "
    "shekels, 0 or empty is free. A workshop with several dates sends "
    "sessions (the whole list of dates: it replaces the stored one). "
    "by_arrangement=true means a date is set with each customer."
)

WORKSHOP_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_workshops",
        "title": "My workshops",
        "description": (
            "Her business's workshops (experiences), newest first, with each "
            "one's review status, dates, sign-ups and workshop_id."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "create_workshop",
        "title": "Add a workshop",
        "description": (
            "Add a workshop. Mehamakor's check runs first: an approved one goes "
            "up at once, otherwise it waits for review. location_type: home "
            "(the address stays private, she adds it in the dashboard) or "
            "public. No photo here." + _HOW_TO + " Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                **_FIELD_SCHEMAS,
                "location_type": {"type": "string", "enum": ["home", "public"]},
                "is_recurring": {"type": "boolean"},
                **_CONFIRM,
            },
            "required": ["title", "description", "location_type", "city"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "update_workshop",
        "title": "Change, reschedule or cancel a workshop",
        "description": (
            "Change one workshop (workshop_id from list_my_workshops): send only "
            "what changes. A change to its text or details goes through "
            "Mehamakor's check again (dates, sign-up counts and cancelling do "
            "not). is_active=false cancels it and tells the people who signed "
            "up. participants_count is her own count of people who signed up "
            "off the site, for a workshop without dates; with dates, each date "
            "in sessions has its own participants_count. sessions replaces the "
            "whole list: a date left out is removed and its sign-ups are "
            "cancelled. clear lists fields to empty."
            + _HOW_TO
            + " Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "workshop_id": {"type": "string", "maxLength": 40},
                **_FIELD_SCHEMAS,
                "participants_count": {"type": "integer", "minimum": 0, "maximum": 500},
                "is_active": {"type": "boolean"},
                "clear": {
                    "type": "array",
                    "maxItems": len(_EMPTYABLE),
                    "items": {"type": "string", "enum": list(_EMPTYABLE)},
                },
                **_CONFIRM,
            },
            "required": ["workshop_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

WORKSHOP_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_workshops": tool_list_my_workshops,
    "create_workshop": tool_create_workshop,
    "update_workshop": tool_update_workshop,
}
