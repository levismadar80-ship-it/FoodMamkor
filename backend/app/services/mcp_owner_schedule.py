# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner schedule tools PR)
"""
Module:   mcp_owner_schedule
Purpose:  The owner's AI tools for when: the weekly times she hands orders
          over, and the answer to «are you open on the coming holiday».
Touches:  producer_order_windows, only through the dashboard's own save
          (routers/product_order_offer.py replace_week) ·
          producers.special_hours, only through routers/holiday_hours.py ·
          the owner tools' shared write budget.
Does NOT: change the ordering settings (mcp_owner_order_settings.py, which
          also reads these times), the opening hours of a place
          (mcp_owner_hours.py), or one special date (update_page_details).
Related:  services/mcp_owner_page_writes.py (preview, token, save) ·
          services/holiday_hours.py · docs/MCP.md «Owner tools».
History:  refs MEH-2109 (27/12/2026)
"""

from __future__ import annotations

from datetime import date
from typing import Any, Callable, get_args

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.product_orders import PRODUCT_ORDER_MAX_WINDOWS
from app.services.holiday_hours_answer import holiday_business, save_holiday_choice
from app.services.order_offer_week import check_places, replace_week
from app.schemas.holiday_hours import HolidayHoursChoiceIn
from app.schemas.product_order_offer import ZONE_NAME_MAX, Fulfilment, OrderWindowsIn
from app.services.delivery_zones import zone_days_after
from app.services.holiday_hours import _weekday_ranges, question_for
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_order_settings import _ORDERS_URL
from app.services.mcp_owner_order_settings import _ensure_orders, _windows
from app.services.mcp_owner_page import _EDIT_URL, holiday_days
from app.utils.weekdays import DAY_KEYS

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _confirm_flag, _known_page_args
from app.services.mcp_owner_page_writes import _page_preview, _page_token_ok
from app.services.mcp_owner_page_writes import _page_validated, _require_write, _stale
from app.services.mcp_owner_product_setup import _refusals
from app.services.order_places import pickup_points, point_text
from app.services.producer_me_writes import _lock_producer_updates

_TIME_KEYS = {"day", "start", "end", "fulfilment", "location_id", "zone_name"}


def _saved_as(action: str, url: str, **extra: Any) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        **extra,
        "dashboard_url": site_url(url),
    }


# ------------------------------------------------------ set_order_times


def _window_in(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict) or set(raw) - _TIME_KEYS:
        raise ToolInputError(
            "each time takes day, start, end, fulfilment, location_id, zone_name"
        )
    if raw.get("day") not in DAY_KEYS:
        raise ToolInputError("day must be a weekday in English, such as sunday")
    return {
        "weekday": DAY_KEYS.index(raw["day"]),
        "start_time": raw.get("start"),
        "end_time": raw.get("end"),
        "fulfilment": raw.get("fulfilment"),
        "location_id": raw.get("location_id"),
        "zone_name": raw.get("zone_name"),
    }


def _week_after(body: OrderWindowsIn) -> list[dict[str, Any]]:
    """The week as get_order_settings will show it once saved."""
    rows = sorted(body.windows, key=lambda w: (w.weekday, w.start_time))
    return [
        {
            "day": DAY_KEYS[w.weekday],
            "start": w.start_time.strftime("%H:%M"),
            "end": w.end_time.strftime("%H:%M"),
            "fulfilment": w.fulfilment,
            "location_id": str(w.location_id) if w.location_id else None,
            "zone_name": w.zone_name,
        }
        for w in rows
    ]


def _week_key(week: list[dict[str, Any]]) -> list[Any]:
    """Two times that start together come from the database in any order."""
    return sorted([str(v) for v in row.values()] for row in week)


def tool_set_order_times(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"times"})
    _require_write(ctx)
    _ensure_orders()
    raw = arguments.get("times")
    if not isinstance(raw, list):
        raise ToolInputError("times must be the whole week, a list")
    body: OrderWindowsIn = _page_validated(
        OrderWindowsIn, {"windows": [_window_in(r) for r in raw]}
    )
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "set_order_times"
    confirmed = _confirm_flag(arguments)
    if confirmed:
        _lock_producer_updates(db, producer.id)
        db.refresh(producer, with_for_update=True)
    with _refusals():
        placed = check_places(db, producer, body)
    if len(placed.windows) != len(body.windows):
        # The dashboard drops these silently; an app must hear it.
        db.rollback()
        raise ToolInputError(
            "One of the places is no longer a pickup point. Take location_id "
            "from pickup_points in get_order_settings."
        )
    now, after = _windows(db, producer.id), _week_after(body)
    args = {"times": after}
    action = "Replace the weekly times she hands orders over"
    if not confirmed:
        if _week_key(now) == _week_key(after):
            raise ToolInputError("Nothing to change: the times are already so.")
        preview = _page_preview(
            ctx, tool, action, args, {"times": now}, {"times": after}, _week_key(now)
        )
        preview["effect"] = _week_effect(ctx, now, after)
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _week_key(now), token):
        db.rollback()
        raise _stale()

    def save(_tasks: BackgroundTasks) -> None:
        replace_week(db, producer.id, body)
        db.commit()

    _apply(ctx, token, save, attempts=(tool, "30/hour"))
    return _saved_as(action, _ORDERS_URL, times=_windows(db, producer.id))


def _own_places(week: list[Any]) -> set[str]:
    """The pickup points and delivery zones with times of their own."""
    return {str(r["location_id"] or r["zone_name"]) for r in week} - {"None"}


def _week_effect(ctx: Any, now: list[Any], after: list[Any]) -> str | None:
    """What the two lists do not say by themselves."""
    db, producer = ctx.db, ctx.session.producer
    if not after:
        return "She will have no weekly times left for pickup or delivery."
    notes = []
    gone = {str(r) for r in now} - {str(r) for r in after}
    if gone:
        notes.append(f"{len(gone)} of the times she has now will be gone or changed.")
    # A place with one time of its own stops using the shared ones
    # (order_places.expand_to_points), though no time was removed.
    names = {str(p.id): point_text(p) for p in pickup_points(db, producer.id)}
    for place in sorted(_own_places(after) - _own_places(now)):
        notes.append(
            f'"{names.get(place, place)}" will have only the times set for it, '
            "not the shared ones."
        )
    zone_times = [(r["zone_name"], DAY_KEYS.index(r["day"])) for r in after]
    for zone, days in zone_days_after(db, producer, zone_times).items():
        notes.append(
            f'Her page will show these delivery days for "{zone}": {", ".join(days)}.'
        )
    return " ".join(notes) or None


# ------------------------------------------------------ answer_holiday_hours


def _ranges_on(producer: Any, day: dict[str, str], usual: bool) -> list[Any]:
    """The hours the page will show that date; none = closed. A weekday she
    does not work stays closed «as usual» too."""
    on = date.fromisoformat(day["date"])
    return _weekday_ranges(producer.order_window, on) if usual else []


def tool_answer_holiday_hours(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"choice"})
    _require_write(ctx)
    body: HolidayHoursChoiceIn = _page_validated(
        HolidayHoursChoiceIn, {"choice": arguments.get("choice")}
    )
    db: Session = ctx.db
    tool = "answer_holiday_hours"
    with _refusals():
        producer = holiday_business(db, ctx.session.user)
    confirmed = _confirm_flag(arguments)
    if confirmed:
        _lock_producer_updates(db, producer.id)
        db.refresh(producer, with_for_update=True)
    asked = question_for(producer)
    if asked is None:
        db.rollback()
        raise ToolInputError(
            "No coming holiday day waits for an answer (holiday_days_not_set in "
            "get_my_page is empty). For one date use update_page_details."
        )
    args = {"choice": body.choice}
    # «As usual» copies the weekly hours, so the yes binds them too.
    bound = [asked, producer.order_window]
    open_as_usual = body.choice == "as_usual"
    action = (
        "Say she is open as usual on the coming holiday days"
        if open_as_usual
        else "Say she is closed on the coming holiday days"
    )
    if not confirmed:
        days = holiday_days(asked)
        before = {"days": days, "hours": "not said"}
        after = {
            "days": [
                {**d, "ranges": _ranges_on(producer, d, open_as_usual)} for d in days
            ],
            "hours": "as usual" if open_as_usual else "closed",
        }
        return _page_preview(ctx, tool, action, args, before, after, bound=bound)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound, token):
        db.rollback()
        raise _stale()
    written = _apply(
        ctx,
        token,
        lambda _tasks: save_holiday_choice(db, producer, body.choice),
        attempts=(tool, "20/hour"),
    )
    return _saved_as(action, _EDIT_URL, days_set=len(written))


# ------------------------------------------------------ tool list

_CLOCK = {"type": "string", "maxLength": 5}

SCHEDULE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "set_order_times",
        "title": "Set the times orders are handed over",
        "description": (
            "Replace the whole week of times customers can choose for pickup "
            "or delivery. Read hand_over_times in get_order_settings first and "
            "send every time that stays, with the change she asked for. day in "
            "English, start and end HH:MM. location_id (from pickup_points) "
            "or zone_name (from delivery_zones) only when a time is for that "
            "place alone; a place with a time of its own no longer uses the "
            "shared times, so send all of its times. Not the opening hours of the shop. Preview first, "
            "then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "times": {
                    "type": "array",
                    "maxItems": PRODUCT_ORDER_MAX_WINDOWS,
                    "items": {
                        "type": "object",
                        "properties": {
                            "day": {"type": "string", "enum": list(DAY_KEYS)},
                            "start": _CLOCK,
                            "end": _CLOCK,
                            "fulfilment": {
                                "type": "string",
                                "enum": list(get_args(Fulfilment)),
                            },
                            "location_id": {"type": "string", "maxLength": 40},
                            "zone_name": {"type": "string", "maxLength": ZONE_NAME_MAX},
                        },
                        "required": ["day", "start", "end", "fulfilment"],
                        "additionalProperties": False,
                    },
                },
                **_CONFIRM,
            },
            "required": ["times"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
    {
        "name": "answer_holiday_hours",
        "title": "Say if she is open on the coming holiday",
        "description": (
            "Answer for all the coming holiday days she has not set yet "
            "(holiday_days_not_set in get_my_page): as_usual (open in her "
            "weekly hours) or closed. For other hours, or one date, use "
            "update_page_details. Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "choice": {"type": "string", "enum": ["as_usual", "closed"]},
                **_CONFIRM,
            },
            "required": ["choice"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

SCHEDULE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "set_order_times": tool_set_order_times,
    "answer_holiday_hours": tool_answer_holiday_hours,
}
