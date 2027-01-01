# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner order settings PR)
"""
Module:   mcp_owner_order_settings
Purpose:  Two tools of the owner MCP server for ordering on the site: read
          the business's order settings (and whether customers can order
          now, and if not why), and change them, including switching ordering
          on and off. The change is preview, then confirm, like every other
          owner write tool.
Touches:  producer_order_settings (one row a business, the dashboard's own
          write: same schema, same restock follow-up) · reads
          producer_order_windows · the rate-limit store (the owner tools'
          shared write budget, mcp_owner_page_writes).
Does NOT: change the hand-over windows (mcp_owner_schedule.py), the
          alcohol mark (admin only), or take a producer_id (the business
          comes from the connection).
Related:  routers/product_orders.py `put_my_order_settings` (the same save) ·
          schemas/product_orders.py `ProducerOrderSettingsIn` (the checks) ·
          services/product_order_menu.py `takes_orders` (when customers can
          order) · services/mcp_owner_page_writes.py (the shared preview,
          token and budget) · docs/MCP.md «Owner tools».
History:  Sapir 13/12/2026 «שבית העסק יוכל לעשות הכל דרך הmcp» (refs MEH-2109).
"""

from __future__ import annotations

from typing import Any, Callable

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.product_orders import ProducerOrderSettings, ProducerOrderWindow
from app.models.product_orders import (
    CUSTOM_REQUEST_MAX_LEAD_DAYS,
    PRODUCT_ORDER_HORIZON_MAX_DAYS,
    PRODUCT_ORDER_HORIZON_MIN_DAYS,
    PRODUCT_ORDER_MAX_CUTOFF_HOURS,
    PRODUCT_ORDER_MAX_LEAD_HOURS,
    SELLER_ADDRESS_MAX,
)
from app.schemas.product_orders import (
    BUSINESS_ID_CHECK_DETAIL,
    MAX_AUTO_CONFIRM_SLOT_CAP,
    MAX_MIN_ORDER_AGOROT,
    ProducerOrderSettingsIn,
    mistyped_business_id,
)
from app.services import order_places, product_lead_days, product_restock
from app.services.capabilities import orders_stopped
from app.services.delivery_zones import zone_names
from app.services.mcp_directory import ToolInputError, site_url
from app.services.product_order_menu import takes_site_orders
from app.services.mcp_owner_orders import _orders_enabled
from app.services.mcp_owner_page import _READ, _require
from app.services.mcp_owner_page_writes import (
    _CONFIRM,
    _WRITE,
    _apply,
    _clear_list,
    _confirm_flag,
    _known_page_args,
    _page_preview,
    _page_token_ok,
    _page_validated,
    _require_write,
    _stale,
)
from app.services.product_order_menu import takes_orders
from app.services.seller_details import check_seller_address

_ORDERS_URL = "producer/dashboard/orders"
_WEEKDAYS = (
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
)

# MCP argument → producer_order_settings column, one to one except the money
# (shekels here, agorot in the row, like every other owner tool).
SETTING_ARGS = (
    "enabled",
    "business_id_number",
    "seller_address",
    "auto_confirm",
    "auto_confirm_slot_cap",
    "auto_confirm_repeats",
    "cancel_cutoff_hours",
    "shabbat_observant",
    "min_order_ils",
    "slot_minutes",
    "lead_time_hours",
    "time_mode",
    "horizon_days",
    "custom_requests",
    "custom_lead_days",
)
_COLUMNS = tuple(a for a in SETTING_ARGS if a != "min_order_ils") + (
    "min_order_agorot",
)


def _ensure_orders() -> None:
    if not _orders_enabled():
        raise ToolInputError("Ordering is not switched on for Mehamakor yet.")


def _stored_settings(db: Session, producer_id: Any) -> dict[str, Any]:
    """The saved settings as the settings form holds them, or the defaults a
    business that never saved has (ordering off)."""
    from app.services.product_order_guards import default_order_settings, order_settings

    row = order_settings(db, producer_id)
    source = default_order_settings(db, producer_id)
    if row is not None:
        source = {col: getattr(row, col) for col in _COLUMNS}
    return {col: source.get(col) for col in _COLUMNS}


def _agorot_to_ils(agorot: int | None) -> int | float | None:
    if agorot is None:
        return None
    return agorot // 100 if agorot % 100 == 0 else agorot / 100


def _settings_view(stored: dict[str, Any]) -> dict[str, Any]:
    """What the owner reads: the form's fields, money in shekels."""
    out = {k: v for k, v in stored.items() if k != "min_order_agorot"}
    out["min_order_ils"] = _agorot_to_ils(stored["min_order_agorot"])
    return {arg: out[arg] for arg in SETTING_ARGS}


def _windows(db: Session, producer_id: Any) -> list[dict[str, Any]]:
    rows = (
        db.query(ProducerOrderWindow)
        .filter(ProducerOrderWindow.producer_id == producer_id)
        .order_by(ProducerOrderWindow.weekday, ProducerOrderWindow.start_time)
        .all()
    )
    return [
        {
            "day": _WEEKDAYS[row.weekday],
            "start": row.start_time.strftime("%H:%M"),
            "end": row.end_time.strftime("%H:%M"),
            "fulfilment": row.fulfilment,
            "location_id": str(row.location_id) if row.location_id else None,
            "zone_name": row.zone_name,
        }
        for row in rows
    ]


def _order_blockers(ctx: Any, stored: dict[str, Any], windows: list[Any]) -> list[str]:
    """Each reason customers cannot order now, in words an assistant can
    repeat. Empty when they can."""
    from app.services.product_order_guards import order_settings

    producer = ctx.session.producer
    reasons: list[str] = []
    if not stored["enabled"]:
        reasons.append("Ordering is switched off in the settings.")
    if not stored["business_id_number"]:
        reasons.append(
            "No business number (מספר עוסק or ת״ז, 9 digits): the order form "
            "must show it, so ordering cannot be switched on without it."
        )
    if not windows:
        reasons.append(
            "No hand-over times yet: customers have no time to pick. Set them "
            "with set_order_times."
        )
    if orders_stopped(ctx.db, producer.id):
        reasons.append(
            "Paid orders are stopped until the owner approves the payment terms "
            'in the dashboard, on the page "המסלול שלכם".'
        )
    if not reasons and not takes_orders(producer, order_settings(ctx.db, producer.id)):
        reasons.append(
            "The page is not live on the site yet (or is marked as opening "
            "soon), so customers cannot order from it."
        )
    return reasons


def tool_get_order_settings(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    if arguments:
        raise ToolInputError("get_order_settings takes no arguments")
    _require(ctx, "business:read")
    _ensure_orders()
    db: Session = ctx.db
    producer_id = ctx.session.producer.id
    stored = _stored_settings(db, producer_id)
    windows = _windows(db, producer_id)
    reasons = _order_blockers(ctx, stored, windows)
    return {
        "settings": _settings_view(stored),
        "hand_over_times": windows,
        "pickup_points": [
            {"location_id": str(p.id), "label": p.label, "city": p.city}
            for p in order_places.pickup_points(db, producer_id)
        ],
        "delivery_zones": sorted(zone_names(ctx.session.producer)),
        "customers_can_order": not reasons,
        "why_not": reasons,
        "dashboard_url": site_url(_ORDERS_URL),
    }


# ------------------------------------------------------ update_order_settings


def _merged(stored: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    """The whole form with the given fields changed: the save takes the whole
    form, so a field the app did not send keeps its saved value."""
    data = dict(stored)
    for arg in SETTING_ARGS:
        if arg not in arguments:
            continue
        value = arguments[arg]
        if arg == "min_order_ils":
            if value is not None and (
                isinstance(value, bool) or not isinstance(value, (int, float))
            ):
                raise ToolInputError(
                    "min_order_ils must be a number of shekels; to have none, name it in clear"
                )
            agorot = None if value is None else round(value * 100)
            if agorot is not None and not 0 <= agorot <= MAX_MIN_ORDER_AGOROT:
                raise ToolInputError("min_order_ils is out of range")
            data["min_order_agorot"] = agorot
        else:
            data[arg] = value
    return data


def _save_settings(
    db: Session, producer_id: Any, body: ProducerOrderSettingsIn
) -> dict[str, Any]:
    """The dashboard PUT's own body (routers/product_orders.py
    put_my_order_settings), without its HTTP layer."""
    from app.services.product_order_guards import (
        apply_order_settings,
        order_settings_for_write,
    )

    row = order_settings_for_write(db, producer_id)
    apply_order_settings(db, row, body.model_dump(exclude_unset=True))
    db.commit()
    # Ordering may have just reopened: requests kept while it was off go out.
    product_restock.take_due_for_producer(db, producer_id)
    return _stored_settings(db, producer_id)


def _lock_row(db: Session, producer_id: Any) -> None:
    """Hold the saved row (if any) until the save commits, so no other save
    lands between the token check and this one."""
    db.query(ProducerOrderSettings).filter(
        ProducerOrderSettings.producer_id == producer_id
    ).with_for_update().first()


# The three settings that may be empty; an app empties one by naming it in
# `clear` (every input schema carries one plain type, MEH-2109 contract test).
_CLEARABLE = (
    "business_id_number",
    "seller_address",
    "auto_confirm_slot_cap",
    "min_order_ils",
)


def _settings_action(changed: list[str], enabled: Any) -> str:
    """What the owner is asked to approve, in one sentence."""
    if enabled is True:
        others = ", ".join(c for c in changed if c != "enabled")
        return "Switch ordering on" + (f" and change {others}" if others else "")
    if enabled is False:
        return "Switch ordering off (customers can no longer order on the site)"
    return "Change the ordering settings: " + ", ".join(changed)


def _add_consequences(
    ctx: Any, preview: dict[str, Any], after: dict[str, Any], *, switches_on: bool
) -> None:
    """What the change does beyond the settings themselves."""
    if "lead_time_hours" in after:
        page = ctx.session.producer
        hours = after["lead_time_hours"]
        stated = page.order_lead_days
        shown = product_lead_days.page_days_after(stated, hours)
        # MEH-4821: a page that states no days shows the site orders' notice.
        if stated is None and takes_site_orders(ctx.db, page):
            stated = product_lead_days.site_order_days(ctx.db, page.id)
            shown = product_lead_days.whole_days(hours)
        if shown != stated:  # MEH-4145: she approves the page's change too
            preview["page_change"] = {
                "order_days_ahead": {"before": stated, "after": shown}
            }
    if switches_on and not _windows(ctx.db, ctx.session.producer.id):
        preview["warning"] = (
            "There are no hand-over times yet, so customers will not be "
            "able to pick a time until they are set (set_order_times)."
        )


def tool_update_order_settings(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(SETTING_ARGS) | {"clear"})
    _require_write(ctx)
    cleared = _clear_list(arguments, _CLEARABLE)
    arguments = {
        **{k: v for k, v in arguments.items() if k != "clear"},
        **{k: None for k in cleared},
    }
    _ensure_orders()
    changed = sorted(a for a in SETTING_ARGS if a in arguments)
    if not changed:
        raise ToolInputError("Nothing to change: give at least one setting.")
    db: Session = ctx.db
    producer_id = ctx.session.producer.id
    tool = "update_order_settings"
    action = _settings_action(changed, arguments.get("enabled"))

    def check(stored: dict[str, Any]) -> tuple[ProducerOrderSettingsIn, dict[str, Any]]:
        # Validate now, so the owner never approves what the save would refuse.
        body: ProducerOrderSettingsIn = _page_validated(
            ProducerOrderSettingsIn, _merged(stored, arguments)
        )
        if mistyped_business_id(body.business_id_number, stored["business_id_number"]):
            raise ToolInputError(BUSINESS_ID_CHECK_DETAIL)
        clean = {**stored, **body.model_dump(exclude_unset=True)}
        return body, {arg: _settings_view(clean)[arg] for arg in changed}

    args = {arg: arguments[arg] for arg in changed}
    if not _confirm_flag(arguments):
        stored = _stored_settings(db, producer_id)
        _, after = check(stored)
        before = {arg: _settings_view(stored)[arg] for arg in changed}
        preview = _page_preview(
            ctx, tool, action, args, before, after, bound=_settings_view(stored)
        )
        switches_on = arguments.get("enabled") is True
        _add_consequences(ctx, preview, after, switches_on=switches_on)
        return preview
    _lock_row(db, producer_id)
    stored = _stored_settings(db, producer_id)
    if not _page_token_ok(
        ctx, tool, args, _settings_view(stored), arguments.get("confirm_token")
    ):
        db.rollback()
        raise _stale()
    body, _ = check(stored)
    producer, user = ctx.session.producer, ctx.session.user
    saved: dict[str, Any] = _apply(
        ctx,
        arguments.get("confirm_token"),
        lambda tasks: _save_with(tasks, db, producer, user, body),
    )
    windows = _windows(db, producer_id)
    reasons = _order_blockers(ctx, saved, windows)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "settings": _settings_view(saved),
        "customers_can_order": not reasons,
        "why_not": reasons,
        "dashboard_url": site_url(_ORDERS_URL),
    }


def _save_with(
    tasks: BackgroundTasks,
    db: Session,
    producer: Any,
    user: Any,
    body: ProducerOrderSettingsIn,
) -> dict[str, Any]:
    check_seller_address(db, tasks, producer, user, body)
    return _save_settings(db, producer.id, body)


_SETTING_PROPS: dict[str, Any] = {
    "enabled": {
        "type": "boolean",
        "description": "Customers can order on the site. Needs business_id_number.",
    },
    "business_id_number": {
        "type": "string",
        "maxLength": 20,
        "description": (
            "Her business number (מספר עוסק / ח״פ) or ID number, 9 digits. "
            "Shown to customers on the order form, as the law asks."
        ),
    },
    "seller_address": {
        "type": "string",
        "maxLength": SELLER_ADDRESS_MAX,
        "description": (
            'The address customers see under "פרטי המוכר" before they buy, and '
            "in the confirmation email. Anyone who opens it can read it, so send "
            "only an address she gave for this; never copy her saved business "
            "address. Without it, only the city is shown."
        ),
    },
    "auto_confirm": {
        "type": "boolean",
        "description": "Approve orders by themselves, up to auto_confirm_slot_cap per time slot.",
    },
    "auto_confirm_slot_cap": {
        "type": "integer",
        "minimum": 1,
        "maximum": MAX_AUTO_CONFIRM_SLOT_CAP,
    },
    "auto_confirm_repeats": {
        "type": "boolean",
        "description": "With auto_confirm off: approve the later weeks of a weekly order she approved once.",
    },
    "cancel_cutoff_hours": {
        "type": "integer",
        "minimum": 0,
        "maximum": PRODUCT_ORDER_MAX_CUTOFF_HOURS,
        "description": "Until how many hours before hand-over a customer may cancel.",
    },
    "shabbat_observant": {"type": "boolean", "description": "No orders on Shabbat."},
    "min_order_ils": {
        "type": "number",
        "minimum": 0,
        "maximum": MAX_MIN_ORDER_AGOROT / 100,
        "description": "Smallest order, in shekels. To have none, name it in clear.",
    },
    "slot_minutes": {
        "type": "integer",
        "minimum": 30,
        "maximum": 120,
        "enum": [30, 60, 120],
        "description": "How long one hand-over slot is.",
    },
    "lead_time_hours": {
        "type": "integer",
        "minimum": 0,
        "maximum": PRODUCT_ORDER_MAX_LEAD_HOURS,
        "description": (
            "How many hours ahead an order must be sent. A page that states how "
            "many days ahead to order then states the new number (under 24: nothing)."
        ),
    },
    "time_mode": {
        "type": "string",
        "enum": ["slots", "day"],
        "description": "slots: the customer picks an hour. day: she picks only the day.",
    },
    "horizon_days": {
        "type": "integer",
        "minimum": PRODUCT_ORDER_HORIZON_MIN_DAYS,
        "maximum": PRODUCT_ORDER_HORIZON_MAX_DAYS,
        "description": "How many days ahead customers can order.",
    },
    "custom_requests": {
        "type": "boolean",
        "description": "Customers may send a personal request (something not on the menu).",
    },
    "custom_lead_days": {
        "type": "integer",
        "minimum": 1,
        "maximum": CUSTOM_REQUEST_MAX_LEAD_DAYS,
    },
    "clear": {
        "type": "array",
        "maxItems": len(_CLEARABLE),
        "items": {"type": "string", "enum": list(_CLEARABLE)},
        "description": "Settings to empty: no business number, no cap, no minimum.",
    },
}

ORDER_SETTINGS_TOOLS: list[dict[str, Any]] = [
    {
        "name": "get_order_settings",
        "title": "Ordering settings",
        "description": (
            "How customers order on her page: whether ordering is on, her "
            "business number, auto-approval, minimum order, how far ahead, "
            "the hand-over times, and whether customers can order right now "
            "(with each reason if not)."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {},
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "update_order_settings",
        "title": "Switch ordering on or off, or change how it works",
        "description": (
            "Change any of the ordering settings; the rest keep their saved "
            "value. To switch ordering on, send enabled=true with her 9-digit "
            "business_id_number (if not saved yet). Preview first, then "
            "confirm. The hand-over times are set in the dashboard."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {**_SETTING_PROPS, **_CONFIRM},
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "idempotentHint": True},
    },
]

ORDER_SETTINGS_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "get_order_settings": tool_get_order_settings,
    "update_order_settings": tool_update_order_settings,
}
