# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (owner page tools PR)
"""
Module:   mcp_owner_page_writes
Purpose:  The page write tools of the owner MCP server: order hours, special
          dates, payment and delivery costs; a pause or vacation; a product's
          price, stock, ingredients, allergens and storage; a new product.
          Every one is preview, then confirm, like the order tools.
Touches:  producers, products, product_tags — only through the dashboard's
          own saves (producer_owner_update.update_owner_producer and
          owner_page_writes), so the same validation, AI review, admin pings
          and alerts run · the rate-limit store (a write budget per business).
Does NOT: check the token or the owner (oauth_server, before any tool), take
          a producer_id (the business comes from the connection), touch the
          name, phone, address, photos or categories of the page, or delete
          anything.
Related:  services/mcp_owner_page.py (the read tools) ·
          services/mcp_owner_orders.py `_run` (the same preview/confirm) ·
          services/mcp_confirm_token.py · docs/MCP.md «Owner tools».
History:  owner page tools (08/12/2026, refs MEH-2109).

The confirm token binds the connection, the tool, the exact arguments and
the values they replace as they stood at the preview. A confirm runs only if
nothing changed in between (checked under the same lock the save takes), so
an app cannot apply what the owner did not see, and a token cannot be
replayed once the page moved on.
"""

from __future__ import annotations

import logging
from datetime import date
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from typing import Any, Callable, get_args
from uuid import UUID

import anyio
from fastapi import BackgroundTasks, HTTPException
from limits import parse as parse_limit
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm import Session

from app.alcohol_names import is_alcoholic_name, is_strong_name
from app.allergens import (  # guard-ok: the owner of the fact itself
    NOT_VEGAN_ALLERGENS,
    NOT_VEGETARIAN_ALLERGENS,
)
from app.limits import enforce_cap
from app.models import Product
from app.models.product_alcohol import settle_alcohol
from app.rate_limit import limiter
from app.schemas.catalog import ProductCreate, ProductUpdate
from app.models.product_orders import PRODUCT_LEAD_DAYS_MAX, PriceUnit
from app.schemas.producer import ProducerUpdate, WRITABLE_AVAILABILITY_STATES
from app.schemas.site import AvailabilityStateUpdate
from app.services import mcp_confirm_token as confirm_token
from app.services import price_jump, product_restock
from app.models import product_prices
from app.services.mcp_directory import ToolInputError, site_url
from app.services.mcp_owner_orders import _orders_enabled, _validated
from app.services.mcp_owner_page import (
    _order_window,
    _payment,
    _product_view,
    _day_ranges,
    _special_hours,
)
from app.services.owner_page_writes import (
    create_owner_product,
    set_owner_availability,
    update_owner_product,
)
from app.services.availability_validation import (
    AvailabilityValidationError,
    resolve_vacation_until,
    validate_transition,
)
from app.services.owner_products import (
    apply_product_update,
    mark_owner_edits,
    own_pairs,
    own_product_or_404,
    product_count,
)
from app.services.producer_me_writes import _lock_producer_updates
from app.services.producer_owner_update import update_owner_producer
from app.utils.weekdays import DAY_KEYS

logger = logging.getLogger(__name__)

_PURPOSE = b"mcp-owner-page-confirm:"
# The dashboard allows 30 page saves and 60 product saves an hour; an app
# gets one budget for every applied write of one business (not per app), so
# ten connected apps cannot multiply it.
WRITE_BUDGET = "60/hour"
# MEH-4900: every confirm counts here, a refused one too: it may already have
# paid for the text review. Twice the write budget, so corrections still fit.
TRY_BUDGET = "120/hour"
_BUDGET_NAMESPACE = "mcp-owner-page-write"
# A confirm token is spent when it is used: kept longer than CONFIRM_TTL, so
# it cannot come back while it would still verify. The limiter's in-memory
# store is per process; the app runs one worker (startup.py refuses more).
_SPENT = "1/30minutes"
_SPENT_NAMESPACE = "mcp-owner-page-token"
# A tool whose dashboard route has its own limit (an AI check of the text
# runs on every try) counts every confirm that reaches the save, refused or
# not, as that route does: a refused confirm keeps its token, so without this
# a client could replay it at the transport limit, one AI call each.
_ATTEMPT_NAMESPACE = "mcp-owner-attempt"
_EDIT_URL = "producer/dashboard/edit"

# MCP argument → ProducerUpdate field, for update_page_details.
PAGE_FIELDS = {
    "order_window": "order_window",
    "special_hours": "special_hours",
    "payment": "payment_info",
    "delivery_fee_ils": "delivery_fee",
    "free_delivery_above_ils": "free_delivery_above",
    "delivery_min_order_ils": "delivery_min_order",
    "order_days_ahead": "order_lead_days",  # MEH-4145
}
# MCP argument → Product column, for update_product / create_product.
PRODUCT_FIELDS = {
    "name": "name",
    "description": "description",
    "price_min_ils": "price_min",
    "price_max_ils": "price_max",
    "price_unit": "price_unit",
    "in_stock": "in_stock",
    "ingredients": "ingredients",
    "allergens": "allergens",
    "may_contain": "may_contain",
    "no_allergens": "no_allergens",
    "contains_alcohol": "contains_alcohol",
    "alcohol_strong": "alcohol_strong",
    "storage_info": "storage_info",
    "sold_from": "available_from",
    "sold_until": "available_until",
    "min_order_qty": "min_order_qty",
    "order_qty_step": "order_qty_step",
    "goes_with": "pairs_with",
    "gluten_detail": "gluten_detail",
    "nuts_detail": "nuts_detail",
    "vegan": "is_vegan",
    "vegetarian": "is_vegetarian",
}
# A new product has no partners yet: they are chosen once it is saved.
_NOT_ON_CREATE = {"in_stock", "goes_with"}
_PRICE_ARGS = ("price_min_ils", "price_max_ils")
# models/catalog.py ends a running sale when the regular price changes.
_ENDS_SALE_NOTE = (
    "A sale runs on this product: changing its price ends the sale now, and a "
    "new one can open only after 30 days at the new price."
)
# Optional product fields an app may clear (send their name in `clear`).
_PRODUCT_CLEARABLE = (
    "description",
    "price_min_ils",
    "price_max_ils",
    "ingredients",
    "allergens",
    "may_contain",
    "storage_info",
    "sold_from",
    "sold_until",
    "min_order_qty",
    "order_qty_step",
    "goes_with",
    "gluten_detail",
    "nuts_detail",
)


# ---------------------------------------------------------------- helpers


def _require_write(ctx: Any) -> None:
    if not ctx.session.has_scope("business:write"):
        raise ToolInputError(
            "This connection was not given 'business:write'. Ask the owner to connect again."
        )


def _known_page_args(arguments: dict[str, Any], allowed: set[str]) -> None:
    extra = set(arguments) - allowed - {"confirm", "confirm_token"}
    if extra:
        raise ToolInputError(f"Unknown argument(s): {', '.join(sorted(extra))}")


def _confirm_flag(arguments: dict[str, Any]) -> bool:
    confirm = arguments.get("confirm", False)
    if not isinstance(confirm, bool):
        raise ToolInputError("confirm must be true or false")
    return confirm


def _clear_list(arguments: dict[str, Any], allowed: tuple[str, ...]) -> list[str]:
    raw = arguments.get("clear", [])
    if not isinstance(raw, list) or not all(isinstance(x, str) for x in raw):
        raise ToolInputError("clear must be a list of argument names")
    unknown = [x for x in raw if x not in allowed]
    if unknown:
        raise ToolInputError(f"clear: {unknown[0]} cannot be cleared here")
    both = [x for x in raw if x in arguments]
    if both:
        raise ToolInputError(f"{both[0]}: give a value or clear it, not both")
    return sorted(set(raw))


# The one check of a tool's arguments; the other tool files take it from here.
_page_validated = _validated


def _http_message(exc: HTTPException) -> str:
    detail = exc.detail
    if isinstance(detail, dict):
        return str(detail.get("message") or detail.get("detail") or detail)
    return str(detail)


def _budget_ok(producer_id: Any) -> bool:
    """One write budget per business, spent only by a save that went through
    (a refused one costs nothing). A broken counter must not switch the
    tools off (REUSES: routers/chat_owner.py `_heavy_allowed`)."""
    try:
        item = parse_limit(WRITE_BUDGET)
        return bool(limiter._limiter.test(item, _BUDGET_NAMESPACE, str(producer_id)))
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("owner MCP write budget unavailable: %s", e)
        return True


def _spend_budget(producer_id: Any) -> None:
    try:
        limiter._limiter.hit(
            parse_limit(WRITE_BUDGET), _BUDGET_NAMESPACE, str(producer_id)
        )
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("owner MCP write budget unavailable: %s", e)


def _attempt_ok(attempts: tuple[str, str], producer_id: Any) -> bool:
    """Count this try against the tool's own limit; False once it is used up.
    A broken counter must not switch the tool off (logged)."""
    tool, limit = attempts
    try:
        return bool(
            limiter._limiter.hit(
                parse_limit(limit), _ATTEMPT_NAMESPACE, tool, str(producer_id)
            )
        )
    except Exception as e:  # noqa: BLE001 — best-effort ceiling, logged
        logger.warning("owner MCP attempt limit unavailable: %s", e)
        return True


def _token_unspent(token: str) -> bool:
    """False once a save went through with this token."""
    try:
        return bool(limiter._limiter.test(parse_limit(_SPENT), _SPENT_NAMESPACE, token))
    except Exception as e:  # noqa: BLE001 — logged; the bound values still guard
        logger.warning("owner MCP spent-token store unavailable: %s", e)
        return True


def _spend_token(token: str) -> None:
    try:
        limiter._limiter.hit(parse_limit(_SPENT), _SPENT_NAMESPACE, token)
    except Exception as e:  # noqa: BLE001 — logged; the bound values still guard
        logger.warning("owner MCP spent-token store unavailable: %s", e)


def _async_call(task: Any) -> Callable[[], Any]:
    async def call() -> Any:
        return await task.func(*task.args, **task.kwargs)

    return call


def _run_after_commit(tasks: BackgroundTasks) -> None:
    """Run what the save queued for after its response (admin pings, alerts,
    restock notes) here, in the tool's thread, after the commit, each on its
    own, a failure logged and never undoing the save.

    Not on the HTTP response's BackgroundTasks: those run inside the MCP
    deadline (db_bulkhead.py) after the SDK answers, and a deadline or cancel
    that hits the save drops them all. This thread is not cut by a cancel
    (the SDK waits for it), so the pings always follow a committed save; the
    cost is that the answer waits for them."""
    for task in tasks.tasks:
        try:
            if task.is_async:
                anyio.from_thread.run(_async_call(task))
            else:
                task.func(*task.args, **task.kwargs)
        except Exception:  # noqa: BLE001 — the save already committed
            logger.exception("owner MCP after-save task failed: %s", task.func)


def _page_token(ctx: Any, tool: str, args: dict[str, Any], before: Any) -> str:
    return confirm_token.issue(_PURPOSE, ctx.session.grant.id, [tool, args, before])


def _page_token_ok(
    ctx: Any, tool: str, args: dict[str, Any], before: Any, token: Any
) -> bool:
    """The token matches this preview and no save used it yet (a second use
    fails even when the values went back to what they were). Checked under
    the save's lock; _apply spends it once the save went through."""
    return confirm_token.valid(
        _PURPOSE, ctx.session.grant.id, [tool, args, before], token
    ) and _token_unspent(str(token))


def _page_preview(  # noqa: PLR0913 — a preview's whole shape
    ctx: Any,
    tool: str,
    action: str,
    args: dict[str, Any],
    before: Any,
    after: Any,
    bound: Any = None,
) -> dict[str, Any]:
    """The token binds `args` and `bound` (default: `before`); a tool binds
    more than it shows there, e.g. the row's updated_at."""
    bound_before = before if bound is None else bound
    shown = {k: v for k, v in args.items() if k != "clear" or v}
    return {
        "preview": True,
        "applied": False,
        "action": action,
        "will_apply": shown,
        "before": before,
        "after": after,
        "confirm_token": _page_token(ctx, tool, args, bound_before),
        "next_step": (
            "Show the owner what will change on her page (before and after) "
            "in her language. Only if she says yes, call this tool again with "
            "the same arguments, confirm=true and this confirm_token. It goes "
            "live on her page as soon as it is applied."
        ),
    }


def _stale() -> ToolInputError:
    return ToolInputError(
        "This confirmation does not match a current preview (the page "
        "changed, the arguments differ, or it is older than 15 minutes). Call "
        "again without confirm to get a new preview."
    )


def _apply(
    ctx: Any,
    token: Any,
    save: Callable[[BackgroundTasks], Any],
    attempts: tuple[str, str] | None = None,
) -> Any:
    """Run one dashboard save, its errors as tool errors, then its pings.

    `attempts` is (tool, limit) for a tool whose dashboard route has a limit
    of its own (group buys, workshops, recipes, review replies). Every try
    counts, against it and against TRY_BUDGET."""
    db: Session = ctx.db
    producer_id = ctx.session.producer.id
    if attempts is not None and not _attempt_ok(attempts, producer_id):
        db.rollback()
        raise ToolInputError(
            f"Too many tries of {attempts[0]} in a short time (the dashboard "
            f"allows {attempts[1]}). Try again later, or do it in the dashboard."
        )
    if not _attempt_ok(("any", TRY_BUDGET), producer_id) or not _budget_ok(producer_id):
        db.rollback()
        raise ToolInputError(
            "Too many changes from AI apps in the last hour. Try again later, "
            "or make it in the dashboard."
        )
    tasks = BackgroundTasks()
    try:
        result = save(tasks)
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(_http_message(exc)) from None
    except Exception:
        db.rollback()
        logger.exception("owner MCP page write failed")
        raise ToolInputError(
            "The change may not have been saved. Read the page again "
            "(get_my_page or list_my_products) before trying again, or check "
            "the dashboard."
        ) from None
    _spend_budget(ctx.session.producer.id)
    _spend_token(str(token))
    # The dashboard's button is marked before the pings, which can be slow.
    on_saved = getattr(ctx.session, "on_saved", None)
    if on_saved is not None:
        on_saved()
    _run_after_commit(tasks)
    return result


# ------------------------------------------------------ update_page_details


def _version(producer: Any) -> str | None:
    """producers.updated_at: any save of the row moves it (onupdate)."""
    stamp = producer.updated_at
    return stamp.isoformat() if stamp else None


def _page_snapshot(producer: Any, keys: list[str]) -> dict[str, Any]:
    full = {
        "order_window": _order_window(producer.order_window),
        "special_hours": _special_hours(producer.special_hours),
        "payment": _payment(producer.payment_info),
        "delivery_fee_ils": producer.delivery_fee,
        "free_delivery_above_ils": producer.free_delivery_above,
        "delivery_min_order_ils": producer.delivery_min_order,
        "order_days_ahead": producer.order_lead_days,
    }
    return {key: full[key] for key in keys}


def _special_hours_to_stored(value: Any, now: Any) -> dict[str, Any]:
    """`now`: the stored dates. A date sent back as it is keeps its «as usual»
    mark (MEH-4568), which the tools do not show, so it still follows her week."""
    was = now if isinstance(now, dict) else {}
    if not isinstance(value, list):
        raise ToolInputError("special_hours must be a list of dates")
    stored: dict[str, Any] = {}
    for entry in value:
        if not isinstance(entry, dict) or not isinstance(entry.get("date"), str):
            raise ToolInputError("special_hours: every entry needs a date")
        if entry["date"] in stored:
            raise ToolInputError(f"special_hours: {entry['date']} appears twice")
        day: dict[str, Any] = {"ranges": entry.get("ranges", [])}
        if entry.get("note"):
            day["note"] = entry["note"]
        old = was.get(entry["date"])
        if isinstance(old, dict) and old.get("as_usual") is True:
            if _day_ranges(old.get("ranges")) == day["ranges"]:
                day["as_usual"] = True
        stored[entry["date"]] = day
    return stored


def _page_update(
    arguments: dict[str, Any], clear: list[str], producer: Any
) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for arg, field in PAGE_FIELDS.items():
        if arg in clear:
            data[field] = None
        elif arg in arguments:
            value = arguments[arg]
            if arg == "special_hours":
                value = _special_hours_to_stored(value, producer.special_hours)
            if arg.endswith("_ils") and (
                isinstance(value, bool) or not isinstance(value, int)
            ):
                raise ToolInputError(f"{arg} must be a whole number of shekels")
            data[field] = value
    return data


def tool_update_page_details(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(PAGE_FIELDS) | {"clear"})
    _require_write(ctx)
    clear = _clear_list(arguments, tuple(PAGE_FIELDS))
    data = _page_update(arguments, clear, ctx.session.producer)
    if not data:
        raise ToolInputError("Nothing to change: give at least one field or clear.")
    # Validate now, so the owner never approves what the save would refuse.
    validated: ProducerUpdate = _page_validated(ProducerUpdate, data)
    clean = validated.model_dump(exclude_unset=True)
    args = {arg: clean[field] for arg, field in PAGE_FIELDS.items() if field in clean}
    if "special_hours" in args:
        args["special_hours"] = _special_hours(args["special_hours"])
    if "payment" in args:
        args["payment"] = _payment(args["payment"])
    if "order_window" in args:
        args["order_window"] = _order_window(args["order_window"])
    keys = sorted(args)
    producer = ctx.session.producer
    tool = "update_page_details"
    action = "Change the page's " + ", ".join(keys)
    bound = {**args, "clear": clear}
    if not _confirm_flag(arguments):
        before = _page_snapshot(producer, keys)
        return _page_preview(
            ctx, tool, action, bound, before, args, bound=[before, _version(producer)]
        )
    saved = _confirm_producer_save(
        ctx,
        (tool, bound),
        lambda p: _page_snapshot(p, keys),
        validated,
        arguments.get("confirm_token"),
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "page": _page_snapshot(saved, keys),
        "dashboard_url": site_url(_EDIT_URL),
    }


def _confirm_producer_save(
    ctx: Any,
    call: tuple[str, dict[str, Any]],
    snapshot: Callable[[Any], dict[str, Any]],
    validated: Any,
    token: Any,
) -> Any:
    """The confirm half of a tool that saves through the dashboard's PUT.

    Shared by update_page_details and update_business_profile
    (mcp_owner_profile.py). The save's own lock is taken first: no other owner
    save of this page (the dashboard PUT or another app) lands between the
    token check and the save (a transaction-scoped lock, re-entrant).
    `call` is the tool name and the arguments the token is bound to.
    """
    tool, bound = call
    db: Session = ctx.db
    producer = ctx.session.producer
    _lock_producer_updates(db, producer.id)
    db.refresh(producer)
    before = snapshot(producer)
    if not _page_token_ok(ctx, tool, bound, [before, _version(producer)], token):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    return _apply(
        ctx,
        token,
        lambda tasks: update_owner_producer(db, user, validated, tasks),
    )


# ------------------------------------------------------ set_availability


def _availability_view(producer: Any) -> dict[str, Any]:
    until = producer.vacation_until
    return {
        "state": producer.availability_state,
        "vacation_until": until.isoformat() if until else None,
    }


def _check_availability(producer: Any, data: AvailabilityStateUpdate) -> None:
    """The save's own checks, run at the preview too, so the owner never
    approves a change the save would refuse (a past return date)."""
    try:
        validate_transition(producer.availability_state, data.state)
        resolve_vacation_until(data.state, data.vacation_until)
    except AvailabilityValidationError as e:
        detail = e.detail()
        message = detail.get("message") if isinstance(detail, dict) else detail
        raise ToolInputError(str(message)) from None


def tool_set_availability(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, {"state", "vacation_until"})
    _require_write(ctx)
    state = arguments.get("state")
    if state not in WRITABLE_AVAILABILITY_STATES:
        raise ToolInputError(
            f"state must be one of {', '.join(WRITABLE_AVAILABILITY_STATES)}"
        )
    data: AvailabilityStateUpdate = _page_validated(
        AvailabilityStateUpdate,
        {"state": state, "vacation_until": arguments.get("vacation_until")},
    )
    if state != "on_vacation" and data.vacation_until is not None:
        raise ToolInputError("vacation_until is only for state=on_vacation")
    args = {
        "state": state,
        "vacation_until": data.vacation_until.isoformat()
        if data.vacation_until
        else None,
    }
    db: Session = ctx.db
    producer = ctx.session.producer
    tool = "set_availability"
    action = (
        (
            "Pause orders and show a break until the return date"
            if data.vacation_until
            else 'Pause orders and show "סגור זמנית" (temporarily closed, no return date)'
        )
        if state == "on_vacation"
        else "Take orders again"
    )
    _check_availability(producer, data)
    if not _confirm_flag(arguments):
        before = _availability_view(producer)
        return _page_preview(
            ctx, tool, action, args, before, args, bound=[before, _version(producer)]
        )
    # Serializes with the other AI-app saves and the page PUT; the dashboard's
    # own availability switch takes no lock, so it can still win the race
    # (last write wins, as between two dashboard tabs).
    _lock_producer_updates(db, producer.id)
    db.refresh(producer)
    bound = [_availability_view(producer), _version(producer)]
    if not _page_token_ok(ctx, tool, args, bound, arguments.get("confirm_token")):
        db.rollback()
        raise _stale()
    _apply(
        ctx,
        arguments.get("confirm_token"),
        lambda _tasks: set_owner_availability(db, producer, data),
    )
    db.refresh(producer)
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "availability": _availability_view(producer),
    }


# ------------------------------------------------------ products


def _shekels_arg(arg: str, value: Any) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise ToolInputError(f"{arg} must be a number of shekels")
    try:
        amount = Decimal(str(value))
    except InvalidOperation:
        raise ToolInputError(f"{arg} must be a number of shekels") from None
    if not amount.is_finite():
        raise ToolInputError(f"{arg} must be a number of shekels")
    # The column is NUMERIC(10,2): show at the preview what will be stored.
    return str(amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def _product_data(arguments: dict[str, Any], clear: list[str]) -> dict[str, Any]:
    data: dict[str, Any] = {}
    for arg, field in PRODUCT_FIELDS.items():
        if arg == "in_stock":
            continue  # not a product-card field: see tool_update_product
        if arg in clear:
            data[field] = None
        elif arg in arguments:
            value = arguments[arg]
            data[field] = _shekels_arg(arg, value) if arg in _PRICE_ARGS else value
    return data


def _product_args(product_like: dict[str, Any]) -> dict[str, Any]:
    """The validated values, in the argument names the app sent."""
    out: dict[str, Any] = {}
    for arg, field in PRODUCT_FIELDS.items():
        if field in product_like:
            value = product_like[field]
            if isinstance(value, Decimal):
                value = format(value.normalize(), "f")
            elif isinstance(value, date):
                value = value.isoformat()
            elif field == "pairs_with":
                value = [str(i) for i in value or []]
            out[arg] = value
    return out


def _mirror_single_price(product: Product, data: dict[str, Any]) -> None:
    """A single price is stored as min == max: moving it moves both, as the
    dashboard's one price box does."""
    if (
        "price_min" in data
        and "price_max" not in data
        and product.price_max is not None
        and product.price_max == product.price_min
    ):
        data["price_max"] = data["price_min"]


def _stock_arg(arguments: dict[str, Any]) -> bool | None:
    if "in_stock" not in arguments:
        return None
    value = arguments["in_stock"]
    if not isinstance(value, bool):
        raise ToolInputError("in_stock must be true or false")
    if not _orders_enabled():
        raise ToolInputError(
            "in_stock is part of ordering on Mehamakor, which is not open yet."
        )
    return value


def _product_id(arguments: dict[str, Any]) -> UUID:
    try:
        return UUID(str(arguments.get("product_id")))
    except ValueError:
        raise ToolInputError(
            "product_id must be a product id from list_my_products"
        ) from None


def _refuse_diet_conflict(view: dict[str, Any]) -> None:
    """An assistant never leaves a product marked vegan with milk in it: the
    mark is a claim to the customer, and one of the two is a mistake."""
    contains = set(view.get("allergens") or [])  # guard-ok: what she is saving
    for mark, never in (
        ("vegan", NOT_VEGAN_ALLERGENS),
        ("vegetarian", NOT_VEGETARIAN_ALLERGENS),
    ):
        clash = sorted(contains.intersection(never))
        if view.get(mark) and clash:
            raise ToolInputError(
                f"The product would be marked {mark} and also contain "
                f"{', '.join(clash)}. Ask the owner which is right, then send both."
            )
    if view.get("gluten_free") and "gluten" in contains:
        raise ToolInputError(
            "The product is marked gluten free, so it cannot also contain "
            "gluten. If it does, she first removes the mark in the dashboard."
        )


def _product_after(
    product: Product, payload: dict[str, Any], stock: bool | None, keys: list[str]
) -> dict[str, Any]:
    """The product as the save will leave it: the save's own row rules
    (owner_products.apply_product_update: the price pair, «מכיל» over «עלול
    להכיל», no «אין אלרגנים» beside a code) run on a detached copy."""
    columns = {
        attr.key: getattr(product, attr.key)
        for attr in sa_inspect(Product).column_attrs
    }
    copy = Product(**columns)
    try:
        apply_product_update(copy, payload)
    except HTTPException as exc:
        raise ToolInputError(_http_message(exc)) from None
    if stock is not None:
        copy.in_stock = stock  # type: ignore[assignment]
    # MEH-3218: the save marks a drink by its name; she sees it before her yes.
    settle_alcohol(copy, str(product.name), bool(product.contains_alcohol))
    view = _product_view(copy)
    marks = ("contains_alcohol", "alcohol_strong")
    changed = [k for k in marks if getattr(copy, k) != getattr(product, k)]
    keys = list(dict.fromkeys([*keys, *changed]))
    if {"vegan", "vegetarian", "allergens"} & set(keys):
        _refuse_diet_conflict(view)
    return {key: view.get(key) for key in keys}


def _refuse_foreign_pairs(db: Session, product: Product, data: ProductUpdate) -> None:
    """The save's own check of «מתאים גם», already at the preview."""
    try:
        own_pairs(db, product, data.pairs_with)
    except HTTPException as exc:
        raise ToolInputError(_http_message(exc)) from None


def _price_notes(product: Product, before: Any, after: Any) -> dict[str, str]:
    """A note for the preview when this edit changes the regular price under a
    running sale, or moves a price so far that it may be a slip (MEH-4821)."""
    keys = (*_PRICE_ARGS, "price_unit")
    changed = any(before.get(key) != after.get(key) for key in keys)
    ends_sale = changed and product_prices.sale_running(product)
    far = price_jump.note_for((before.get(k), after.get(k)) for k in _PRICE_ARGS)
    notes = [note for note in (_ENDS_SALE_NOTE if ends_sale else None, far) if note]
    return {"note": " ".join(notes)} if notes else {}


def tool_update_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(PRODUCT_FIELDS) | {"product_id", "clear"})
    _require_write(ctx)
    db: Session = ctx.db
    producer = ctx.session.producer
    try:
        product = own_product_or_404(db, producer.id, _product_id(arguments))
    except HTTPException:
        raise ToolInputError("No product with that id on this page.") from None
    clear = _clear_list(arguments, _PRODUCT_CLEARABLE)
    data = _product_data(arguments, clear)
    stock = _stock_arg(arguments)
    if not data and stock is None:
        raise ToolInputError("Nothing to change: give at least one field or clear.")
    _mirror_single_price(product, data)
    validated: ProductUpdate = _page_validated(ProductUpdate, data)
    _refuse_foreign_pairs(db, product, validated)
    args = {
        "product_id": str(product.id),
        **_product_args(validated.model_dump(exclude_unset=True)),
    }
    if stock is not None:
        args["in_stock"] = stock
    keys = [k for k in args if k != "product_id"]
    tool = "update_product"
    action = f'Change product "{product.name}": ' + ", ".join(keys)

    def snapshot() -> dict[str, Any]:
        current = _product_view(product)
        return {key: current.get(key) for key in keys}

    payload = validated.model_dump(exclude_unset=True)
    if not _confirm_flag(arguments):
        after = _product_after(product, payload, stock, keys)
        # Products have no row version, so the token binds the whole product:
        # a dashboard edit of any field since the preview (one the save's rules
        # read, such as allergens) makes it stale.
        preview = _page_preview(
            ctx, tool, action, args, snapshot(), after, bound=_product_view(product)
        )
        return {**preview, **_price_notes(product, preview["before"], after)}
    # The save's own row lock, taken first (update_owner_product re-takes it).
    db.refresh(product, with_for_update=True)
    token = arguments.get("confirm_token")
    if not _page_token_ok(ctx, tool, args, _product_view(product), token):
        db.rollback()
        raise _stale()
    user = ctx.session.user

    def save(tasks: BackgroundTasks) -> Product:
        # One transaction: the stock switch is flushed first, so the save's
        # own refresh-with-lock reads it back and its commit carries both.
        if stock is not None:
            # MEH-4467: the next sheet sync does not undo it.
            mark_owner_edits(product, {"in_stock": stock})
            product.in_stock = stock  # type: ignore[assignment]
            db.flush()
            # REUSES: routers/product_order_offer.py put_product_ordering —
            # back in stock tells the buyers who asked (MEH-4000).
            tasks.add_task(product_restock.take_due, db, product)
        if data:
            return update_owner_product(db, user, product, validated, tasks)
        db.commit()
        db.refresh(product)
        return product

    saved = _apply(ctx, arguments.get("confirm_token"), save)

    return {
        "preview": False,
        "applied": True,
        "action": action,
        "product": _product_view(saved),
        "dashboard_url": site_url(_EDIT_URL),
    }


def tool_create_product(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known_page_args(arguments, set(PRODUCT_FIELDS) - _NOT_ON_CREATE)
    _require_write(ctx)
    if "name" not in arguments:
        raise ToolInputError("name is required")
    data = _product_data(arguments, [])
    validated: ProductCreate = _page_validated(ProductCreate, data)
    sent = {PRODUCT_FIELDS[arg] for arg in arguments if arg in PRODUCT_FIELDS}
    args = _product_args({k: v for k, v in validated.model_dump().items() if k in sent})
    db: Session = ctx.db
    producer = ctx.session.producer
    _refuse_diet_conflict(args)
    if validated.contains_alcohol is None and is_alcoholic_name(validated.name):
        args["contains_alcohol"] = True
        args["alcohol_strong"] = is_strong_name(validated.name)
    tool = "create_product"
    action = f'Add a new product "{validated.name}" to the page (no photo yet)'

    def count() -> int:
        # Bound with the token: a product added or removed since the preview
        # makes it stale. Single use comes from _spend_token.
        return product_count(db, producer.id)

    if not _confirm_flag(arguments):
        try:
            enforce_cap(count(), "products")  # the save's own cap, at the preview too
        except HTTPException as exc:
            raise ToolInputError(_http_message(exc)) from None
        return _page_preview(ctx, tool, action, args, {"products": count()}, args)
    # Serializes with other AI-app saves; the dashboard's add-product route
    # takes no lock, so one product can still land beside this one.
    _lock_producer_updates(db, producer.id)
    if not _page_token_ok(
        ctx, tool, args, {"products": count()}, arguments.get("confirm_token")
    ):
        db.rollback()
        raise _stale()
    user = ctx.session.user
    saved = _apply(
        ctx,
        arguments.get("confirm_token"),
        lambda tasks: create_owner_product(db, user, validated, tasks),
    )
    return {
        "preview": False,
        "applied": True,
        "action": action,
        "product": _product_view(saved),
        "dashboard_url": site_url(_EDIT_URL),
        "photo_hint": "Add a photo in the dashboard: products without one look empty on the page.",
    }


# ------------------------------------------------------ tool list

_WRITE = {
    "readOnlyHint": False,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": False,
}
_CONFIRM = {
    "confirm": {
        "type": "boolean",
        "description": "Only after the owner saw the preview and said yes.",
    },
    "confirm_token": {
        "type": "string",
        "maxLength": confirm_token.TOKEN_MAX,
        "description": "From the preview.",
    },
}
_RANGES = {
    "type": "array",
    "maxItems": 3,
    "items": {
        "type": "object",
        "properties": {
            "open": {
                "type": "string",
                "maxLength": 5,
                "pattern": "^[0-2][0-9]:[0-5][0-9]$",
            },
            "close": {
                "type": "string",
                "maxLength": 5,
                "pattern": "^[0-2][0-9]:[0-5][0-9]$",
            },
        },
        "required": ["open", "close"],
        "additionalProperties": False,
    },
}
_SHEKELS = {"type": "integer", "minimum": 0, "maximum": 100000}
_PRICE = {"type": "number", "minimum": 1, "maximum": 10000}
_ALLERGENS = {
    "type": "array",
    "maxItems": 50,
    "items": {"type": "string", "maxLength": 40},
    "description": "Allergen codes, as list_my_products shows them.",
}

_SEASON_DAY = {"type": "string", "format": "date", "maxLength": 10}
_ORDER_QTY = {"type": "integer", "minimum": 2, "maximum": 99}


_DETAIL = {"type": "string", "maxLength": 80}


def _product_props() -> dict[str, Any]:
    return {
        "name": {"type": "string", "minLength": 1, "maxLength": 200},
        "description": {"type": "string", "maxLength": 2000},
        "price_min_ils": {
            **_PRICE,
            "description": "Price in shekels (or the low end of a range).",
        },
        "price_max_ils": {
            **_PRICE,
            "description": "High end of a range; omit for one price.",
        },
        "price_unit": {
            "type": "string",
            "enum": list(get_args(PriceUnit)),
            "description": "What the price is for.",
        },
        "in_stock": {
            "type": "boolean",
            "description": "false = shown as out of stock.",
        },
        "ingredients": {"type": "string", "maxLength": 2000},
        "allergens": _ALLERGENS,
        "may_contain": {
            **_ALLERGENS,
            "description": "May contain (cross-contact) codes.",
        },
        "no_allergens": {
            "type": "boolean",
            "description": "She states none of the listed allergens.",
        },
        "contains_alcohol": {
            "type": "boolean",
            "description": "An alcoholic drink (not food made with it). Unset = by name.",
        },
        "alcohol_strong": {
            "type": "boolean",
            "description": "The drink is above 15.5% alcohol.",
        },
        "storage_info": {"type": "string", "maxLength": 300},
        "sold_from": {
            **_SEASON_DAY,
            "description": "First pickup day it is sold; the page shows it earlier, dated.",
        },
        "sold_until": {
            **_SEASON_DAY,
            "description": "Last pickup day; then it leaves the page, not her list.",
        },
        "min_order_qty": {
            **_ORDER_QTY,
            "description": "Fewest units one order may take, in price_unit.",
        },
        "order_qty_step": {
            **_ORDER_QTY,
            "description": "Sold in this many units at a time (6 = by sixes).",
        },
        "goes_with": {
            "type": "array",
            "maxItems": 3,
            "items": {"type": "string", "format": "uuid", "maxLength": 36},
            "description": "Ids of her other products, suggested beside it in the order. Replaces the list.",
        },
        "gluten_detail": {
            **_DETAIL,
            "description": "Which grain, only beside the gluten code.",
        },
        "nuts_detail": {
            **_DETAIL,
            "description": "Which nuts, only beside the tree_nuts code.",
        },
        "vegan": {
            "type": "boolean",
            "description": "She states it is vegan. Never infer it.",
        },
        "vegetarian": {
            "type": "boolean",
            "description": "She states it is vegetarian. Never infer it.",
        },
    }


PAGE_WRITE_TOOLS: list[dict[str, Any]] = [
    {
        "name": "update_page_details",
        "title": "Change hours, payment or delivery costs",
        "description": (
            "Change order hours per weekday, special dates (holidays), how "
            "customers pay, delivery fee / free-delivery threshold / "
            "minimum order, and how many days ahead customers order. order_window and special_hours replace the whole "
            "week or the whole date list: read get_my_page first and send the "
            "full new value. To remove a value, name it in clear. Preview "
            "first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_window": {
                    "type": "object",
                    "properties": {day: _RANGES for day in DAY_KEYS},
                    "additionalProperties": False,
                    "description": "Days she takes orders; a day left out = no orders that day.",
                },
                "special_hours": {
                    "type": "array",
                    "maxItems": 60,
                    "items": {
                        "type": "object",
                        "properties": {
                            "date": {
                                "type": "string",
                                "format": "date",
                                "maxLength": 10,
                            },
                            "ranges": {
                                **_RANGES,
                                "description": "Empty = closed that date.",
                            },
                            "note": {"type": "string", "maxLength": 60},
                        },
                        "required": ["date", "ranges"],
                        "additionalProperties": False,
                    },
                },
                "payment": {
                    "type": "object",
                    "properties": {
                        "methods": {
                            "type": "array",
                            "maxItems": 5,
                            "items": {
                                "type": "string",
                                "enum": [
                                    "bit",
                                    "paybox",
                                    "bank_transfer",
                                    "cash",
                                    "credit_card",
                                ],
                            },
                        },
                        "timing": {
                            "type": "string",
                            "enum": ["advance", "on_pickup", "deposit"],
                        },
                        "note": {"type": "string", "maxLength": 80},
                        "link": {"type": "string", "maxLength": 500},
                    },
                    "additionalProperties": False,
                },
                "delivery_fee_ils": {**_SHEKELS, "description": "0 = free delivery."},
                "free_delivery_above_ils": _SHEKELS,
                "delivery_min_order_ils": _SHEKELS,
                "order_days_ahead": {
                    "type": "integer",
                    "minimum": 1,
                    "maximum": PRODUCT_LEAD_DAYS_MAX,
                    "description": (
                        "Days ahead customers order, shown on the page. When "
                        "she takes orders on the site it also sets that "
                        "notice (up to 7 days)."
                    ),
                },
                "clear": {
                    "type": "array",
                    "maxItems": len(PAGE_FIELDS),
                    "items": {"type": "string", "enum": list(PAGE_FIELDS)},
                },
                **_CONFIRM,
            },
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "set_availability",
        "title": "Pause orders or take orders again",
        "description": (
            "Put the page on a break (state=on_vacation with the date she is "
            'back, shown to customers; with no date the page says "סגור '
            'זמנית", temporarily closed) or take orders again '
            "(state=accepting_orders). Preview first, then confirm."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "state": {"type": "string", "enum": list(WRITABLE_AVAILABILITY_STATES)},
                "vacation_until": {"type": "string", "format": "date", "maxLength": 10},
                **_CONFIRM,
            },
            "required": ["state"],
            "additionalProperties": False,
        },
        "annotations": {**_WRITE, "idempotentHint": True},
    },
    {
        "name": "update_product",
        "title": "Change a product",
        "description": (
            "Change one product (product_id from list_my_products): name, "
            "description, price, unit, stock, ingredients, allergens, "
            "storage, vegan or vegetarian. Send only what changes; to remove a value, name it in "
            "clear. A single price moves both ends. in_stock works only when "
            "ordering is open. Allergen lists replace the whole list. Preview first, "
            "then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "product_id": {"type": "string", "format": "uuid", "maxLength": 36},
                **_product_props(),
                "clear": {
                    "type": "array",
                    "maxItems": len(_PRODUCT_CLEARABLE),
                    "items": {"type": "string", "enum": list(_PRODUCT_CLEARABLE)},
                },
                **_CONFIRM,
            },
            "required": ["product_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "create_product",
        "title": "Add a product",
        "description": (
            "Add a new product to the page, without a photo (she adds one in "
            "the dashboard). Write the name and description in Hebrew as she "
            "wants them shown. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                **{k: v for k, v in _product_props().items() if k != "in_stock"},
                **_CONFIRM,
            },
            "required": ["name"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

PAGE_WRITE_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "update_page_details": tool_update_page_details,
    "set_availability": tool_set_availability,
    "update_product": tool_update_product,
    "create_product": tool_create_product,
}
