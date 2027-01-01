# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner places tools PR)
"""
Module:   mcp_owner_places
Purpose:  The owner's AI tools for her places (a branch, a pickup point, a
          market stand): list them, add one, change one, delete one.
Touches:  producer_locations, only through the dashboard's own saves
          (routers/producer_me_locations.py) · the owner tools' shared write
          budget.
Does NOT: read out, set or change a street address, the map pin, or whether
          the page shows the street. The three go together and are set with the
          dashboard's address search; for a home business they decide whether
          her street is public (MEH-829). A new place shows its town only.
Related:  services/mcp_owner_hours.py (the opening hours of one place) ·
          services/mcp_owner_page_writes.py (preview, token, save) ·
          docs/MCP.md «Owner tools».
History:  refs MEH-2109 (27/12/2026)
"""

from __future__ import annotations

from typing import Any, Callable

from sqlalchemy.orm import Session

from app.constants import (
    GROUP_BUY_LIVE_STATUSES,
    PLACE_FEATURES,
)
from app.data.cities import town_key
from app.limits import enforce_cap
from fastapi import BackgroundTasks
from app.models import ProducerLocation, RescueOffer
from app.models.events import GroupBuy
from app.models.order_destinations import ProducerOrderDestination
from app.models.product_order_repeats import ProductOrderRepeat
from app.models.product_orders import PRODUCT_ORDER_OPEN_STATUSES
from app.models.product_orders import ProducerOrderWindow, ProductOrder
from app.routers.producer_me_locations import (
    create_owner_location,
    delete_owner_location,
    drop_location,
    refuse_delete,
    _reject_last_market_stand,
    check_location_text,
    update_owner_location,
)
from app.schemas.catalog import (
    PICKUP_NOTE_MAX,
    ProducerLocationCreate,
    ProducerLocationUpdate,
)
from app.schemas.schemas import DELIVERY_DAYS
from app.services.city_centroid import city_centroid
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_hours import _HOURS_MAX, _LOCATIONS_URL
from app.services.mcp_owner_hours import _own_place, _owner_places, _place_hours
from app.services.mcp_owner_order_settings import _WEEKDAYS
from app.services.mcp_owner_page import _READ, _require

# One line per few names, so no import block repeats another owner module's.
from app.services.mcp_owner_page_writes import _CONFIRM, _WRITE, _apply
from app.services.mcp_owner_page_writes import _clear_list, _confirm_flag
from app.services.mcp_owner_page_writes import _known_page_args, _page_preview
from app.services.mcp_owner_page_writes import _page_token_ok, _page_validated
from app.services.mcp_owner_page_writes import _require_write, _stale
from app.services.mcp_owner_product_setup import _TRIES, _ai_checked, _refusals
from app.services.producer_me_writes import _lock_producer_updates
from app.services.order_places import ORDER_POINT_KINDS
from app.services.same_town_label import reject_same_city_without_label
from app.utils.clock import utc_now

_KINDS = ("branch", "pickup", "market_stand")
_PICKUP_ONLY = ("pickup_days", "order_cutoff_day", "order_cutoff_time")
_CLEARABLE = ("label", "phone", "pickup_note", "place_features", *_PICKUP_ONLY)
_FIELDS = {"kind", "city", "opening_hours", *_CLEARABLE}


def _day_en(day: Any) -> str | None:
    return _WEEKDAYS[DELIVERY_DAYS.index(day)] if day in DELIVERY_DAYS else None


def _shows_street(loc: Any) -> bool:
    return loc.location_precision == "exact" and bool(loc.address)


def _shows_features(loc: Any) -> bool:
    """An exact place with no pin becomes approximate on its next save
    (producer_me_locations._fill_centroid_when_unpinned)."""
    pinned = loc.lat is not None and loc.lng is not None
    return bool(loc.location_precision == "exact" and pinned)


def _place_view(loc: Any) -> dict[str, Any]:
    """What an app may read. The note of a place whose street is hidden may
    name that street («הרצל 5, דלת אחורית»), so only its being there is said,
    as on the page (schemas/catalog.py ProducerLocationOut)."""
    view = _place_state(loc)
    hidden = bool(loc.pickup_note) and loc.location_precision != "exact"
    if hidden:
        view["pickup_note"] = None
    return {**view, "pickup_note_hidden": hidden}


def _place_state(loc: Any) -> dict[str, Any]:
    """The place in full: what the token binds, never what a tool returns."""
    return {
        **_place_hours(loc),
        "phone": loc.phone,
        "pickup_days": [_day_en(d) for d in loc.pickup_days or []],
        "order_cutoff_day": _day_en(loc.order_cutoff_day),
        "order_cutoff_time": loc.order_cutoff_time,
        "pickup_note": loc.pickup_note,
        "place_features": list(loc.place_features or []),
        "shows_street": _shows_street(loc),
    }


def tool_list_my_locations(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("list_my_locations takes no arguments")
    _require(ctx, "business:read")
    places = _owner_places(ctx.db, ctx.session.producer.id)
    return {
        "locations": [_place_view(loc) for loc in places],
        "dashboard_url": site_url(_LOCATIONS_URL),
    }


# ------------------------------------------------------ save_location


def _pinned_state(loc: Any) -> list[Any]:
    """With the street and pin, so one set in the dashboard meanwhile asks
    again: a town change is allowed only while there is none."""
    return [_place_state(loc), loc.address, loc.lat, loc.lng, loc.location_precision]


def _day_he(day: Any) -> str:
    if day not in _WEEKDAYS:
        raise ToolInputError("days are weekdays in English, such as sunday")
    return DELIVERY_DAYS[_WEEKDAYS.index(day)]


def _patch(arguments: dict[str, Any], clear: list[str]) -> dict[str, Any]:
    """The arguments as the dashboard's form sends them."""
    patch = {k: arguments[k] for k in _FIELDS if k in arguments}
    if "pickup_days" in patch:
        if not isinstance(patch["pickup_days"], list):
            raise ToolInputError("pickup_days must be a list of days")
        patch["pickup_days"] = [_day_he(d) for d in patch["pickup_days"]]
    if "order_cutoff_day" in patch:
        patch["order_cutoff_day"] = _day_he(patch["order_cutoff_day"])
    empty = [k for k, v in patch.items() if v is None or v == ""]
    if empty:
        raise ToolInputError(f"{empty[0]} is empty; to remove a value use clear")
    for name in clear:
        patch[name] = [] if name in ("pickup_days", "place_features") else None
    if arguments.get("make_primary") is True:
        patch["is_primary"] = True
    elif "make_primary" in arguments:
        raise ToolInputError(
            "make_primary can only be true: to change the main place, make "
            "another branch the main one."
        )
    return patch


def _known_town(db: Session, city: Any) -> None:
    if city_centroid(db, city) is None:
        raise ToolInputError(
            "The site does not know this town, so the place would not be on the "
            "map. Write the town's full name in Hebrew."
        )


def _check_new(ctx: Any, body: ProducerLocationCreate) -> None:
    """What the save would refuse, before she is asked."""
    producer_id = ctx.session.producer.id
    _known_town(ctx.db, body.city)
    if body.is_primary and body.kind != "branch":
        raise ToolInputError("Only a branch can be the main place.")
    with _refusals():
        reject_same_city_without_label(ctx.db, producer_id, body.city, body.label)
        enforce_cap(len(_owner_places(ctx.db, producer_id)), "locations")


def _check_town_move(db: Session, loc: ProducerLocation) -> None:
    """A pin or a street stays where it was when only the town's name changes,
    so the town moves here only for a place that stands at its town's centre."""
    centre: Any = city_centroid(db, loc.city)  # type: ignore[arg-type]
    pinned = loc.lat is not None and (loc.lat, loc.lng) != centre
    if loc.address or pinned:
        raise ToolInputError(
            "This place has a street address or a pin of its own, so its town "
            "is changed in the dashboard, together with the address."
        )


def _check_edit(ctx: Any, loc: Any, patch: dict[str, Any]) -> None:
    db: Session = ctx.db
    kind = patch.get("kind", loc.kind)
    if kind != "branch" and (loc.is_primary or patch.get("is_primary")):
        raise ToolInputError(
            "The main place must be a branch. Make another branch the main one first."
        )
    if "city" in patch:
        _known_town(db, patch["city"])
        _check_town_move(db, loc)
    with _refusals():
        if "city" in patch or "label" in patch:
            reject_same_city_without_label(
                db,
                loc.producer_id,
                patch.get("city", loc.city),
                patch.get("label", loc.label),
                exclude_id=loc.id,
            )
        if kind != "market_stand":
            _reject_last_market_stand(db, loc.producer_id, loc)


def _place_after(before: dict[str, Any], patch: dict[str, Any]) -> dict[str, Any]:
    """The place as list_my_locations will show it (pickup_schedule.settle: a
    branch holds no pickup days and no cutoff)."""
    after = {**before, **patch}
    after["pickup_days"] = [_day_en(d) or d for d in after["pickup_days"] or []]
    after["order_cutoff_day"] = (
        _day_en(after["order_cutoff_day"]) or after["order_cutoff_day"]
    )
    after["place_features"] = after["place_features"] or []
    if after["kind"] == "branch":
        after |= {"pickup_days": [], "order_cutoff_day": None}
        after["order_cutoff_time"] = None
    if (after["order_cutoff_day"] is None) != (after["order_cutoff_time"] is None):
        raise ToolInputError("Give order_cutoff_day and order_cutoff_time together.")
    return after


def _refuse_hidden(kind: str, exact: bool, patch: dict[str, Any]) -> None:
    """Values the save would drop, or the page never show, without a word."""
    if kind == "branch" and any(patch.get(k) for k in _PICKUP_ONLY):
        raise ToolInputError(
            "Pickup days and the order cutoff are for a pickup point or a "
            "market stand, not for a branch."
        )
    if patch.get("place_features") and not exact:
        raise ToolInputError(
            "What a visitor finds there is shown only for a place with an exact "
            "address, which is set in the dashboard."
        )


def _times_notes(
    ctx: Any, loc: Any, was: dict[str, Any], after: dict[str, Any]
) -> list[str]:
    """How the weekly order times (set_order_times) meet this change."""
    windows = ctx.db.query(ProducerOrderWindow).filter_by(
        producer_id=ctx.session.producer.id, fulfilment="pickup"
    )
    own = 0 if loc is None else windows.filter_by(location_id=loc.id).count()
    if was.get("kind") in ORDER_POINT_KINDS and after["kind"] == "branch":
        if own or windows.filter_by(location_id=None).count():
            return ["Customers can no longer choose this place for pickup of an order."]
        return []
    if after["kind"] == "branch" or after["pickup_days"] == was.get("pickup_days", []):
        return []
    if own or windows.filter_by(location_id=None).count():
        return [
            "She has weekly order times (set_order_times) for this place, and "
            "while ordering is on the page shows those days instead."
        ]
    return []


def _seen_before(loc: Any, changed: list[str]) -> dict[str, Any]:
    """The values that change, as she may read them. A changed note that the
    page hides is said to be there, or the preview would read as a first note."""
    view = _place_view(loc)
    seen = {k: v for k, v in view.items() if k in changed}
    if "pickup_note" in changed and view["pickup_note_hidden"]:
        seen["pickup_note_hidden"] = True
    return seen


def _place_effect(
    ctx: Any, loc: Any, before: dict[str, Any] | None, after: dict[str, Any]
) -> str | None:
    """What before and after do not say by themselves."""
    exact = loc is not None and loc.location_precision == "exact"
    was = before or {}
    notes = []
    if before is None:
        notes.append(
            "The page will show the town, not a street. A street address and an "
            "exact pin are added in the dashboard."
        )
    main_now = after["is_primary"] and (
        not was.get("is_primary") or after["city"] != was.get("city")
    )
    if main_now and town_key(after["city"]) != town_key(ctx.session.producer.city):
        notes.append(f"The business's own town becomes «{after['city']}».")
    if (
        after["pickup_note"]
        and not exact
        and after["pickup_note"] != was.get("pickup_note")
    ):
        notes.append(
            "The page does not show the pickup note of a place without a "
            "street, only a WhatsApp group link in it."
        )
    if not exact and was.get("pickup_note") not in (None, after["pickup_note"]):
        notes.append(
            "The pickup note she wrote before goes, with any group link in it. "
            "She can read it in the dashboard before she says yes."
        )
    if before and before["pickup_days"] and after["kind"] == "branch":
        notes.append("A branch has no pickup days, so they go.")
    if main_now and before is not None and not before["is_primary"]:
        notes.append("The branch that is the main place now stops being the main one.")
    notes += _times_notes(ctx, loc, was, after)
    return " ".join(notes) or None


def tool_save_location(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, _FIELDS | {"location_id", "make_primary", "clear"})
    _require_write(ctx)
    patch = _patch(arguments, _clear_list(arguments, _CLEARABLE))
    if arguments.get("location_id") is None:
        return _add_location(ctx, arguments, patch)
    return _edit_location(ctx, arguments, patch)


def _add_location(
    ctx: Any, arguments: dict[str, Any], patch: dict[str, Any]
) -> dict[str, Any]:
    if not patch.get("kind") or not patch.get("city"):
        raise ToolInputError("A new place needs kind and city.")
    db: Session = ctx.db
    body: ProducerLocationCreate = _page_validated(
        ProducerLocationCreate, {**patch, "location_precision": "approximate"}
    )
    _refuse_hidden(body.kind, False, patch)
    _check_new(ctx, body)
    others = [_place_hours(x) for x in _owner_places(db, ctx.session.producer.id)]
    # The save makes a first branch the main place by itself.
    main = body.is_primary or (not others and body.kind == "branch")
    after = _place_after(
        {**body.model_dump(include=_FIELDS), "is_primary": main, "shows_street": False},
        {},
    )
    tool, action = "save_location", f"Add a place in «{body.city}»"
    if not _confirm_flag(arguments):
        preview = _page_preview(ctx, tool, action, after, None, after, bound=others)
        preview["effect"] = _place_effect(ctx, None, None, after)
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, after, others, token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    checked = _text_checked(ctx, None, body.model_dump())
    # Two confirms with one token: the second waits here, then finds it spent.
    _lock_producer_updates(db, ctx.session.producer.id)
    others = [_place_hours(x) for x in _owner_places(db, ctx.session.producer.id)]
    if not _page_token_ok(ctx, tool, after, others, token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> ProducerLocation:
        tasks.tasks.extend(checked.tasks)
        return create_owner_location(db, user, body, tasks, text_checked=True)

    return _saved_place(action, _apply(ctx, token, save))


def _text_checked(ctx: Any, loc: Any, payload: dict[str, Any]) -> BackgroundTasks:
    return _ai_checked(
        ctx,
        "save_location",
        _TRIES,
        lambda tasks: check_location_text(
            ctx.db, ctx.session.user, loc, payload, tasks
        ),
    )


def _edit_location(
    ctx: Any, arguments: dict[str, Any], patch: dict[str, Any]
) -> dict[str, Any]:
    if "opening_hours" in patch:
        raise ToolInputError("The hours of a place she has: update_opening_hours.")
    if not patch:
        raise ToolInputError("Nothing to change: give at least one field or clear.")
    db: Session = ctx.db
    loc: Any = _own_place(ctx, arguments["location_id"])
    body: ProducerLocationUpdate = _page_validated(ProducerLocationUpdate, patch)
    clean = body.model_dump(exclude_unset=True)
    before = _place_state(loc)
    after = _place_after(before, clean)
    if loc.location_precision == "exact" and not _shows_features(loc):
        # The save gives such a row its town's centre, and stops the street.
        after["shows_street"] = False
    _refuse_hidden(after["kind"], _shows_features(loc), clean)
    _check_edit(ctx, loc, clean)
    tool = "save_location"
    action = f"Change the place «{loc.label or loc.city or loc.kind}»"
    changed = [k for k in after if after[k] != before[k]]
    args = {"location_id": str(loc.id), **{k: after[k] for k in changed}}
    if not _confirm_flag(arguments):
        if not changed:
            raise ToolInputError("Nothing to change: the place is already so.")
        preview = _page_preview(
            ctx,
            tool,
            action,
            args,
            _seen_before(loc, changed),
            {k: after[k] for k in changed},
            bound=_pinned_state(loc),
        )
        preview["effect"] = _place_effect(ctx, loc, before, after)
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _pinned_state(loc), token):
        db.rollback()
        raise _stale()
    user, place_id = ctx.session.user, loc.id
    checked = _text_checked(ctx, loc, clean)
    _lock_producer_updates(db, ctx.session.producer.id)
    now = _pinned_state(_own_place(ctx, place_id, lock=True))
    if not _page_token_ok(ctx, tool, args, now, token):
        db.rollback()
        raise _stale()

    def save(tasks: BackgroundTasks) -> ProducerLocation:
        tasks.tasks.extend(checked.tasks)
        return update_owner_location(db, user, place_id, body, tasks, text_checked=True)

    return _saved_place(action, _apply(ctx, token, save))


def _saved_place(action: str, saved: Any) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "location": _place_view(saved),
        "dashboard_url": site_url(_LOCATIONS_URL),
    }


# ------------------------------------------------------ delete_location


def _goes_with(db: Session, loc: Any) -> dict[str, int]:
    """What the database deletes with the place (ON DELETE CASCADE), and the
    open orders and group buys that only lose it (SET NULL)."""
    times = db.query(ProducerOrderWindow).filter_by(location_id=loc.id).count()
    alerts = (
        db.query(ProducerOrderDestination).filter_by(pickup_location_id=loc.id).count()
    )
    all_bags = db.query(RescueOffer).filter_by(producer_location_id=loc.id)
    bags = all_bags.filter(
        RescueOffer.status == "active", RescueOffer.pickup_end > utc_now()
    ).count()
    return {
        "order_times": times,
        "order_alerts": alerts,
        "bags": bags,
        "past_bags": all_bags.count() - bags,
        "bag_schedule": int(loc.rescue_schedule is not None),
        "open_orders": db.query(ProductOrder)
        .filter(
            ProductOrder.pickup_location_id == loc.id,
            ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
        )
        .count(),
        "repeats": db.query(ProductOrderRepeat)
        .filter_by(pickup_location_id=loc.id, state="active")
        .count(),
        "group_buys": db.query(GroupBuy)
        .filter(
            GroupBuy.pickup_location_id == loc.id,
            GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
        )
        .count(),
    }


_GOES_TEXT = {
    "order_times": "the weekly order times set for this place alone ({})",
    "order_alerts": "the order alerts sent only for this place ({})",
    "bags": "the surprise bags waiting there ({})",
    "past_bags": "the record of ended or cancelled surprise bags there ({})",
    "bag_schedule": "its weekly surprise-bag schedule",
}


_STAYS_TEXT = {
    "open_orders": "Open orders to collect there stay, without the way to it ({}).",
    "repeats": "Weekly repeat orders collected there go on, with no place set ({}).",
    "group_buys": "Group buys collected there stay, without the pickup place ({}).",
}


def _delete_effect(goes: dict[str, int], last: bool) -> str | None:
    notes = [t.format(goes[k]) for k, t in _STAYS_TEXT.items() if goes[k]]
    lost = [t.format(goes[k]) for k, t in _GOES_TEXT.items() if goes[k]]
    if lost:
        notes.append("These go with it: " + ", ".join(lost) + ".")
    if last:
        notes.append(
            "It is her only place, so the business will have no place on the map."
        )
    return " ".join(notes) or None


def tool_delete_location(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"location_id"})
    _require_write(ctx)
    db: Session = ctx.db
    confirmed = _confirm_flag(arguments)
    loc = _own_place(ctx, arguments.get("location_id"), lock=confirmed)
    with _refusals():
        refuse_delete(db, loc)
    before, goes = _place_view(loc), _goes_with(db, loc)
    bound = [_place_state(loc), goes]
    last = len(_owner_places(db, loc.producer_id)) == 1
    tool, args = "delete_location", {"location_id": str(loc.id)}
    action = f"Delete the place «{loc.label or loc.city or loc.kind}»"
    if not confirmed:
        preview = _page_preview(
            ctx, tool, action, args, before, {"deleted": True}, bound=bound
        )
        preview["effect"] = _delete_effect(goes, last)
        try:
            with _refusals():
                drop_location(db, loc)
        finally:
            # A try only: nothing is deleted, and no row stays locked.
            db.rollback()
        return preview
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, bound, token):
        db.rollback()
        raise _stale()
    user, place_id = ctx.session.user, loc.id
    _apply(
        ctx,
        token,
        lambda tasks: delete_owner_location(db, user, place_id, tasks),  # type: ignore[arg-type]
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "deleted": before["location_id"],
        "dashboard_url": site_url(_LOCATIONS_URL),
    }


# ------------------------------------------------------ tool list

_DAY = {"type": "string", "enum": list(_WEEKDAYS)}

PLACE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_locations",
        "title": "My places and their hours",
        "description": (
            "The places of her business (branch, pickup point, market stand): "
            "location_id, name, town, opening hours, phone, pickup days, order "
            "cutoff and pickup note of each. The street address itself is only "
            "in the dashboard."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "save_location",
        "title": "Add or change a place",
        "description": (
            "Add a place (kind and city, no location_id) or change one "
            "(location_id from list_my_locations and only what changes). kind: "
            "branch = her shop, pickup = a pickup point, market_stand. label = "
            "her name for it; needed for a second place in the same town. "
            "pickup_days and order_cutoff_day with order_cutoff_time (until when "
            "to order for it) are for a pickup point or a stand. "
            "make_primary=true makes a branch the main place. clear removes "
            "values. A street address or pin is set only in the dashboard. "
            "opening_hours only for a new place, later update_opening_hours. "
            "Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "location_id": {"type": "string", "maxLength": 40},
                "kind": {"type": "string", "enum": list(_KINDS)},
                "label": {"type": "string", "maxLength": 200},
                "city": {"type": "string", "maxLength": 100},
                "phone": {"type": "string", "maxLength": 20},
                "opening_hours": {"type": "string", "maxLength": _HOURS_MAX},
                "pickup_days": {"type": "array", "maxItems": 7, "items": _DAY},
                "order_cutoff_day": _DAY,
                "order_cutoff_time": {"type": "string", "maxLength": 5},
                "pickup_note": {"type": "string", "maxLength": PICKUP_NOTE_MAX},
                "place_features": {
                    "type": "array",
                    "maxItems": len(PLACE_FEATURES),
                    "items": {"type": "string", "enum": list(PLACE_FEATURES)},
                },
                "make_primary": {"type": "boolean"},
                "clear": {
                    "type": "array",
                    "maxItems": len(_CLEARABLE),
                    "items": {"type": "string", "enum": list(_CLEARABLE)},
                },
                **_CONFIRM,
            },
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "delete_location",
        "title": "Delete a place",
        "description": (
            "Delete one of her places (location_id from list_my_locations), "
            "for good. Refused for the main place while she has others, and "
            "while customers hold surprise bags to collect there. Preview "
            "first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "location_id": {"type": "string", "maxLength": 40},
                **_CONFIRM,
            },
            "required": ["location_id"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "destructiveHint": True},
    },
]

PLACE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_locations": tool_list_my_locations,
    "save_location": tool_save_location,
    "delete_location": tool_delete_location,
}
