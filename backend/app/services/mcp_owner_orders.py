"""
Module:   mcp_owner_orders
Purpose:  The order tools of the owner MCP server: an AI app the business
          owner connected can list her orders, read one, and confirm, decline
          or propose a change to one — the same moves as the dashboard's
          «הזמנות», through the same service functions.
Touches:  product_orders (read; the moves write through
          services/product_order_actions.py, which also queues the customer's
          message exactly as the dashboard does).
Does NOT: check the token (routers/mcp_owner.py, before any tool runs), take a
          business id (the business is the connection's), or show a
          customer's phone number or street address: the owner reads those in
          the dashboard, and an AI app needs neither to answer her.
Related:  app/routers/product_order_business.py (the dashboard's routes, the
          same moves) · services/mcp_owner_tools.py (registers these) ·
          docs/MCP.md «The owner server».
History:  owner MCP, orders chunk (04/12/2026, refs MEH-2109) — moved ahead of
          chunks B–D so the owner side ships with the customer server.

Every write is preview-and-confirm. The first call returns what would change
and a confirm_token; only a second call with confirm=true, the same arguments
and that token applies it. The token is an HMAC over the connection, the
order, the move, its arguments and the order's last update, so it cannot be
reused for another order or another move, and it dies as soon as the order
changes or after CONFIRM_TTL.
"""

from __future__ import annotations

import logging
import re
from datetime import datetime, time
from typing import Any, Callable, cast
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session, object_session, selectinload

from app.validation_messages import client_hint
from app.market import MARKET  # MEH-4443
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.models.product_orders import (
    PRODUCT_ORDER_OPEN_STATUSES,
    ProductOrder,
)
from app.schemas.product_order_buy import (
    ORDER_NOTE_MAX,
    ConfirmIn,
    NoteIn,
    ProposeChangeIn,
)
from app.schemas.product_orders import MAX_MIN_ORDER_AGOROT
from app.services import mcp_confirm_token as confirm_token
from app.services import product_order_actions as actions
from app.services.city_centroid import city_centroid
from app.services.mcp_directory import ToolInputError, site_url
from app.services.order_access import OrderAccess, visible_orders
from app.services.product_order_punch import owner_cards
from app.services.product_order_copy import order_item_text
from app.services.product_order_handover import hour_agreed
from app.services.product_order_paid import is_unpriced, to_pay_agorot
from app.services.product_order_parcel import PARCEL_LEFT_TEXT_OWNER, is_parcel
from app.services.product_order_state import Actor
from app.utils.money import shekels_text
from app.utils.clock import israel_iso
from app.api_errors import detail_text

logger = logging.getLogger(__name__)

OPEN_STATUSES = PRODUCT_ORDER_OPEN_STATUSES
ALL_STATUSES = (
    *OPEN_STATUSES,
    "handed",
    "declined",
    "cancelled",
    "expired",
    "no_show",
)
LIST_MAX = 50
# MEH-4611: the owner dashboard's own words for each status
# (he.json dashboard.producer.orders.status; tests/test_meh4611_owner_mcp.py
# keeps the two equal).
STATUS_TEXT_HE = {
    "pending": "חדשה",
    "change_proposed": "מחכה לתשובת הלקוח",
    "confirmed": "מאושרת",
    "ready": "מוכנה לאיסוף",
    "handed": "נמסרה",
    "declined": "נדחתה",
    "cancelled": "בוטלה",
    "expired": "בוטלה, לא נענתה בזמן",
    "no_show": "הלקוח לא הגיע",
}
CONFIRM_TTL = confirm_token.CONFIRM_TTL
_TOKEN_MAX = confirm_token.TOKEN_MAX
_ORDERS_URL = "producer/dashboard/orders"
# What a preview asks of the agent, then what the confirm does (`effect`).
NEXT_STEP = (
    "Show the owner this order and the action in her language. Only "
    "if she says yes, call this tool again with the same arguments, "
    "confirm=true and this confirm_token. "
)
CUSTOMER_TOLD = "The customer is told as soon as it is applied."
NOT_TOLD = (
    "Mehamakor does not message the customer about this. Tell the owner to "
    "let the customer know."
)


def _orders_enabled() -> bool:
    from app.services.product_order_guards import product_orders_enabled

    return product_orders_enabled()


def _access(ctx: Any, scope: str) -> OrderAccess:
    if not ctx.session.has_scope(scope):
        raise ToolInputError(
            f"This connection was not given '{scope}'. Ask the owner to connect again."
        )
    if not _orders_enabled():
        raise ToolInputError("Ordering is not switched on for Mehamakor yet.")
    session = ctx.session
    return OrderAccess(session.producer.id, session.user, True)


def _order_id(arguments: dict[str, Any]) -> UUID:
    raw = arguments.get("order_id")
    try:
        return UUID(str(raw))
    except ValueError:
        raise ToolInputError("order_id must be an order id from list_orders") from None


def _owned_order(db: Session, access: OrderAccess, order_id: UUID) -> ProductOrder:
    order = visible_orders(
        db.query(ProductOrder).filter(ProductOrder.id == order_id), access
    ).first()
    if order is None:
        raise ToolInputError(f"No order {order_id} at this business.")
    return order  # type: ignore[no-any-return]


def _shekels(agorot: Any) -> str | None:
    if agorot is None:
        return None
    return f"{shekels_text(int(agorot))} {MARKET.currency_symbol}"


def _iso_time(value: Any) -> str | None:
    """Israel local time with its offset, so an agent reads 10:00 as 10:00
    (MEH-2109: «08:00+00:00» was read aloud as 08:00, staging 13/12)."""
    return israel_iso(value)


def _agorot(value: Any) -> int | None:
    return None if value is None else int(value)


def _order_summary(order: ProductOrder) -> dict[str, Any]:
    fee = int(order.delivery_fee_agorot or 0)
    # MEH-4821: a custom request with no price yet has no sum to say.
    total = None if is_unpriced(order) else to_pay_agorot(order)
    goods = None if total is None else total - fee
    return {
        "id": str(order.id),
        "status": order.status,
        "status_text": PARCEL_LEFT_TEXT_OWNER
        if str(order.status) == "handed" and is_parcel(order)
        else STATUS_TEXT_HE.get(str(order.status), str(order.status)),
        "fulfilment": order.fulfilment,
        "slot_start": _iso_time(order.slot_start),
        "slot_end": _iso_time(order.slot_end),
        # MEH-4611: a day order («השעה בתיאום») and the hour agreed for it.
        "time_coordinated": bool(order.time_coordinated),
        "agreed_start": _iso_time(order.handover_start if hour_agreed(order) else None),
        "agreed_end": _iso_time(order.handover_end if hour_agreed(order) else None),
        "customer_name": order.customer_name,
        # MEH-4876: at the door is this person, and nothing is collected there.
        "gift_recipient_name": order.gift_recipient_name,
        "total": _shekels(total),
        "total_agorot": total,
        # What final_total_agorot replaces: the fee is added to it.
        "goods": _shekels(goods),
        "goods_agorot": goods,
        "delivery_fee": _shekels(order.delivery_fee_agorot),
        "delivery_fee_agorot": _agorot(order.delivery_fee_agorot),
        "is_custom": bool(order.is_custom),
        "paid": order.paid_at is not None,
        # MEH-3962: a weighed line as its weight, as the order card shows it.
        "items": [order_item_text(line) for line in order.items],
    }


def _punch(
    cards: dict[str, dict[str, Any] | None], order: ProductOrder
) -> dict[str, Any] | None:
    """«כרטיסייה ללקוחות»: this customer's card, as the order card shows it."""
    card = cards.get(str(order.customer_phone))
    if card is None:
        return None
    gift = card["gift_order_id"]
    return {
        "stamps": card["stamps"],
        "needed": card["needed"],
        "reward": card["reward"],
        "gift_order_id": None if gift is None else str(gift),
    }


def line_options(stored: Any) -> list[dict[str, Any]]:
    """MEH-4572: the add-ons picked for one unit of a line, as the copy
    stored with the order (a menu edit later does not change it)."""
    return [
        {"group": o.get("group"), "name": o.get("name"), "qty": int(o.get("qty") or 1)}
        for o in (stored or [])
        if isinstance(o, dict)
    ]


def _town(order: ProductOrder) -> str | None:
    """The delivery town. A shipping address may hold any text in its town
    field, a street included, so only a town the site knows is sent."""
    town = str(order.delivery_city) if order.delivery_city else None
    db = object_session(order)
    if town is None or (db is not None and city_centroid(db, town) is not None):
        return town
    return "Not a town the site knows. The owner sees it in the dashboard."


def _order_detail(order: ProductOrder) -> dict[str, Any]:
    proposal = None
    if order.status == "change_proposed":
        offered: Any = order.proposed_total_agorot
        if offered is not None:
            offered = int(offered) + int(order.delivery_fee_agorot or 0)
        proposal = {
            "slot_start": _iso_time(order.handover_start or order.proposed_slot_start),
            "slot_end": _iso_time(order.handover_end or order.proposed_slot_end),
            "total": _shekels(offered),
            "total_agorot": _agorot(offered),
            "note": order.proposal_note,
        }
    return {
        **_order_summary(order),
        "items": [
            {
                "line_id": str(line.id),  # what edit_order_items points at
                "name": line.name,
                "variant": line.variant_name,
                "options": line_options(line.options),
                "qty": line.qty,
                "price_unit": line.price_unit,  # MEH-3962: kg / 100g steps
                "unit_price": _shekels(line.unit_price_agorot),
                "unit_price_agorot": _agorot(line.unit_price_agorot),
                "deal_saving_agorot": int(line.discount_agorot or 0),
                "price_is_estimate": bool(line.price_is_estimate),
                "note": line.note,
            }
            for line in order.items
        ],
        # A custom request had no price when it was sent (MEH-4821).
        "estimated_total": None
        if order.is_custom
        else _shekels(order.estimated_total_agorot),
        "estimated_total_agorot": None
        if order.is_custom
        else _agorot(order.estimated_total_agorot),
        "final_total": _shekels(order.final_total_agorot),
        "final_total_agorot": _agorot(order.final_total_agorot),
        "guests": order.guests,
        # The code itself is the customer's proof at the hand-over; the
        # dashboard does not show it to the business either.
        "pickup_code_required": order.pickup_code is not None,
        "delivery_city": _town(order),
        "tracking_number": order.tracking_number,  # MEH-4467
        "if_runs_out": order.runs_out,  # MEH-4875
        "gift_message": order.gift_message,  # MEH-4876
        "customer_note": order.note,
        "owner_note": order.owner_note,
        "proposal": proposal,
        "created_at": _iso_time(order.created_at),
        "expires_at": _iso_time(order.expires_at),
        "dashboard_url": site_url(_ORDERS_URL),
        "contact_details": "The customer's phone and address are in the dashboard.",
    }


# --- read tools -------------------------------------------------------------


def list_orders(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"status", "limit", "offset"})
    access = _access(ctx, "business:read")
    status = arguments.get("status")
    limit = arguments.get("limit", 20)
    if status is not None and status not in ALL_STATUSES:
        raise ToolInputError(f"status must be one of {', '.join(ALL_STATUSES)}")
    if (
        not isinstance(limit, int)
        or isinstance(limit, bool)
        or not 1 <= limit <= LIST_MAX
    ):
        raise ToolInputError(f"limit must be a whole number from 1 to {LIST_MAX}")
    offset = offset_of(arguments)
    query = visible_orders(ctx.db.query(ProductOrder), access)
    if status is None:
        query = query.filter(ProductOrder.status.in_(OPEN_STATUSES))
    else:
        query = query.filter(ProductOrder.status == status)
    total = query.count()
    orders = (
        query.options(selectinload(ProductOrder.items))
        .order_by(
            ProductOrder.slot_start.asc(),
            ProductOrder.created_at.asc(),
            ProductOrder.id,
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
    cards = owner_cards(
        ctx.db, access.producer_id, [str(o.customer_phone) for o in orders]
    )
    return {
        "orders": [
            {**_order_summary(o), "punch_card": _punch(cards, o)} for o in orders
        ],
        "total": total,
        "shown": len(orders),
        "next_offset": next_offset(offset, len(orders), total),
        "dashboard_url": site_url(_ORDERS_URL),
    }


def get_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"order_id"})
    access = _access(ctx, "business:read")
    order = _owned_order(ctx.db, access, _order_id(arguments))
    cards = owner_cards(ctx.db, access.producer_id, [str(order.customer_phone)])
    return {**_order_detail(order), "punch_card": _punch(cards, order)}


# --- preview-and-confirm ----------------------------------------------------


# MEH-2109: the purpose prefix keeps this MAC from matching any other HMAC
# made with the same secret, the customer server's tokens included.
_PURPOSE = b"mcp-owner-confirm:"


def _move_subject(order: ProductOrder, move: str, args: dict[str, Any]) -> list[Any]:
    return [str(order.id), move, args, str(order.status), _iso_time(order.updated_at)]


def _token(ctx: Any, order: ProductOrder, move: str, args: dict[str, Any]) -> str:
    return confirm_token.issue(
        _PURPOSE, ctx.session.grant.id, _move_subject(order, move, args)
    )


def _token_ok(  # noqa: PLR0913 — the token binds every one of these
    ctx: Any, order: ProductOrder, move: str, args: dict[str, Any], token: Any
) -> bool:
    return confirm_token.valid(
        _PURPOSE, ctx.session.grant.id, _move_subject(order, move, args), token
    )


def _after(
    db: Session,
    order: ProductOrder,
    access: OrderAccess,
    apply: Callable[[Session, Any, Actor], ProductOrder],
) -> dict[str, Any]:
    """The order as the move would leave it. Nothing stays written."""
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]
    trial = db.begin_nested()
    try:
        return _order_detail(apply(db, order.id, actor))
    except HTTPException as exc:
        raise ToolInputError(detail_text(exc.detail)) from None
    finally:
        trial.rollback()


def _pays_after(order: ProductOrder, args: dict[str, Any]) -> dict[str, Any]:
    """What the customer will pay once a price given for the products is in,
    so the owner says yes to that sum and not to one without the delivery."""
    goods = args.get("final_total_agorot", args.get("total_agorot"))
    if goods is None:
        return {}
    if "final_total_agorot" in args and order.status == "pending":
        estimate = any(line.price_is_estimate for line in order.items)
        try:
            actions.check_final_total(order, estimate, int(goods))
        except HTTPException as exc:
            raise ToolInputError(detail_text(exc.detail)) from None
    pays = int(goods) + int(order.delivery_fee_agorot or 0)
    return {"customer_pays": _shekels(pays), "customer_pays_agorot": pays}


def _run(  # noqa: PLR0913 — a write tool's whole shape
    ctx: Any,
    arguments: dict[str, Any],
    move: str,
    args: dict[str, Any],
    describe: str,
    apply: Callable[[Session, Any, Actor], ProductOrder],
    *,
    preview_handover: Callable[
        [Session, ProductOrder], tuple[datetime, datetime] | None
    ]
    | None = None,
    try_first: bool = False,
    effect: str = CUSTOMER_TOLD,
) -> dict[str, Any]:
    """`try_first`: the preview makes the move and takes it back, so it shows
    the order as it would become, and refuses what the move would refuse."""
    access = _access(ctx, "business:write")
    db: Session = ctx.db
    order = _owned_order(db, access, _order_id(arguments))
    confirm = arguments.get("confirm", False)
    if not isinstance(confirm, bool):
        raise ToolInputError("confirm must be true or false")
    if not confirm:
        # Hour orders already have a slot; the write ignores these fields.
        # Only the displayed preview omits them. The token binds all args.
        will_apply = args
        if order.time_coordinated and preview_handover is not None:
            try:
                window = preview_handover(db, order)
            except HTTPException as exc:
                raise ToolInputError(detail_text(exc.detail)) from None
            if window is not None:
                will_apply = {
                    **args,
                    "effective_handover_start": _iso_time(window[0]),
                    "effective_handover_end": _iso_time(window[1]),
                }
        elif not order.time_coordinated:
            will_apply = {
                key: value
                for key, value in args.items()
                if key not in {"handover_from", "handover_to"}
            }
        would_be = (
            {"order_after": _after(db, order, access, apply)} if try_first else {}
        )
        return {
            "preview": True,
            "applied": False,
            "action": describe,
            "will_apply": will_apply,
            **would_be,
            **({} if try_first else _pays_after(order, args)),
            "order": _order_detail(order),
            "confirm_token": _token(ctx, order, move, args),
            "next_step": NEXT_STEP + effect,
        }
    # MEH-2109: check the token against the order under the same locks the
    # move takes (business, then order), so nothing can change it between the
    # check and the move. Both locks are re-entrant inside this transaction.
    actions.lock_business(db, order.producer_id)
    order = actions.lock_order(db, order.id)
    if not _token_ok(ctx, order, move, args, arguments.get("confirm_token")):
        db.rollback()
        raise ToolInputError(
            "This confirmation does not match a current preview (the order "
            "changed, the arguments differ, or it is older than 15 minutes). "
            "Call again without confirm to get a new preview."
        )
    actor = Actor("business", access.user.id)  # type: ignore[arg-type]
    try:
        done = apply(db, order.id, actor)
        db.commit()
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(detail_text(exc.detail)) from None
    except Exception:
        db.rollback()
        logger.exception("owner MCP %s failed on order %s", move, order.id)
        raise ToolInputError(
            "The change could not be applied, and nothing was changed. Try "
            "again, or make it in the dashboard."
        ) from None
    db.refresh(done)
    return {
        "preview": False,
        "applied": True,
        "action": describe,
        "order": _order_detail(done),
        **({"next_step": NOT_TOLD} if effect == NOT_TOLD else {}),
    }


_HHMM = re.compile(r"([01]\d|2[0-3]):([0-5]\d)")


def _handover_hhmm(arguments: dict[str, Any], name: str) -> time | None:
    """MEH-4611: an hour as HH:MM, Israel clock, like the dashboard sends."""
    value = arguments.get(name)
    if value is None:
        return None
    # A strict pattern, not time.fromisoformat: that one reads "10.30" as
    # 10:00:00.3 and "T1030" as 10:30, which would move the agreed hour.
    match = _HHMM.fullmatch(value) if isinstance(value, str) else None
    if match is None:
        raise ToolInputError(f"{name} must be an hour as HH:MM, e.g. 16:30")
    return time(int(match[1]), int(match[2]))


def _handover(arguments: dict[str, Any]) -> tuple[time | None, time | None]:
    return _handover_hhmm(arguments, "handover_from"), _handover_hhmm(
        arguments, "handover_to"
    )


def _hhmm_text(value: time | None) -> str | None:
    return value.strftime("%H:%M") if value is not None else None


def _with_handover(args: dict[str, Any], body: Any) -> dict[str, Any]:
    """The preview names the agreed hour only when one was given, so an hour
    order's preview stays exactly what it was."""
    if body.handover_from is not None:
        args["handover_from"] = _hhmm_text(body.handover_from)
    if body.handover_to is not None:
        args["handover_to"] = _hhmm_text(body.handover_to)
    return args


def _validated(model: Any, data: dict[str, Any]) -> Any:
    """`data` as `model`, or its first problem in words the caller can act on.
    The one wording for every owner and admin tool (mcp_owner_page_writes
    takes it as `_page_validated`)."""
    try:
        return model.model_validate(data)
    except ValidationError as exc:
        first = exc.errors()[0]
        field = ".".join(str(p) for p in first.get("loc", ())) or "arguments"
        # A validator's own ValueError arrives as «Value error, <text>».
        message = str(first.get("msg", "")).removeprefix("Value error, ")
        raise ToolInputError(f"{field}: {message}{client_hint(first)}") from None


def _known(arguments: dict[str, Any], allowed: set[str]) -> None:
    extra = set(arguments) - allowed
    if extra:
        raise ToolInputError(f"Unknown argument(s): {', '.join(sorted(extra))}")


def _only(arguments: dict[str, Any], allowed: set[str]) -> None:
    _known(arguments, allowed | {"order_id", "confirm", "confirm_token"})


def _whole(arguments: dict[str, Any], name: str) -> Any:
    """Agorot are whole numbers as sent: no "12", no true (pydantic's lax mode
    would take both), so what is previewed is what she typed."""
    value = arguments.get(name)
    if value is not None and (not isinstance(value, int) or isinstance(value, bool)):
        raise ToolInputError(f"{name} must be a whole number of agorot")
    return value


def _aware_slot(value: Any) -> Any:
    """A slot without a UTC offset would be read as UTC, two or three hours
    off Israel time, and sent to the customer that way."""
    if value is None:
        return None
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        raise ToolInputError("slot_start must be an ISO time") from None
    if parsed.tzinfo is None:
        raise ToolInputError(
            "slot_start needs a UTC offset, e.g. 2026-12-06T10:00:00+02:00"
        )
    return value


def tool_confirm_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(arguments, {"final_total_agorot", "handover_from", "handover_to"})
    starts, ends = _handover(arguments)
    body = _validated(
        ConfirmIn,
        {
            "final_total_agorot": _whole(arguments, "final_total_agorot"),
            "handover_from": starts,
            "handover_to": ends,
        },
    )
    return _run(
        ctx,
        arguments,
        "confirm",
        _with_handover({"final_total_agorot": body.final_total_agorot}, body),
        "Confirm the order",
        lambda db, oid, actor: actions.business_confirm(
            db,
            oid,
            actor,
            body.final_total_agorot,
            (body.handover_from, body.handover_to),
        ),
        preview_handover=lambda db, order: actions.preview_business_handover(
            db, order, (body.handover_from, body.handover_to)
        ),
    )


def tool_decline_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(arguments, {"note"})
    body = _validated(NoteIn, {"note": arguments.get("note")})
    return _run(
        ctx,
        arguments,
        "decline",
        {"note": body.note},
        "Decline the order",
        lambda db, oid, actor: actions.business_simple_move(
            db, oid, actor, "declined", body.note
        ),
    )


def tool_propose_order_change(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _only(
        arguments,
        {"slot_start", "total_agorot", "note", "handover_from", "handover_to"},
    )
    starts, ends = _handover(arguments)
    body = _validated(
        ProposeChangeIn,
        {
            "slot_start": _aware_slot(arguments.get("slot_start")),
            "total_agorot": _whole(arguments, "total_agorot"),
            "note": arguments.get("note"),
            "handover_from": starts,
            "handover_to": ends,
        },
    )
    return _run(
        ctx,
        arguments,
        "propose",
        _with_handover(
            {
                "slot_start": _iso_time(body.slot_start),
                "total_agorot": body.total_agorot,
                "note": body.note,
            },
            body,
        ),
        "Propose a change to the customer",
        lambda db, oid, actor: actions.business_propose_change(
            db,
            oid,
            actor,
            body.slot_start,
            body.total_agorot,
            body.note,
            (body.handover_from, body.handover_to),
        ),
        preview_handover=lambda db, order: actions.preview_business_handover(
            db,
            order,
            (body.handover_from, body.handover_to),
            body.slot_start
            # Persisted Order timestamps are datetime values; the legacy
            # model's class attributes are typed as SQLAlchemy Column.
            or cast(datetime, order.proposed_slot_start or order.slot_start),
        ),
    )


# --- tool definitions -------------------------------------------------------

_ORDER_ID = {
    "type": "string",
    "maxLength": 36,
    "description": "The order's id, from list_orders.",
}
_CONFIRM = {
    "confirm": {
        "type": "boolean",
        "description": "Leave out (or false) to preview. true applies, with confirm_token.",
    },
    "confirm_token": {
        "type": "string",
        "maxLength": _TOKEN_MAX,
        "description": "The confirm_token the preview returned.",
    },
}
_READ = {
    "readOnlyHint": True,
    "destructiveHint": False,
    "openWorldHint": False,
    "idempotentHint": True,
}
# A move tells the customer and cannot be taken back by the tool.
_WRITE = {
    "readOnlyHint": False,
    "destructiveHint": True,
    "openWorldHint": True,
    "idempotentHint": False,
}
_NOTE = {
    "type": "string",
    "maxLength": ORDER_NOTE_MAX,
}
# MEH-4611: the agreed hour of a day order, as the dashboard asks for it.
_HANDOVER = {
    "handover_from": {
        "type": "string",
        "maxLength": 5,
        "description": (
            "Required when the order's time_coordinated is true: the agreed "
            "hand-over hour, HH:MM Israel time, on the order's day (on the "
            "offered slot's day for a proposal). Ignored otherwise."
        ),
    },
    "handover_to": {
        "type": "string",
        "maxLength": 5,
        "description": "End of that hour, HH:MM Israel time; default one hour later.",
    },
}

ORDER_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_orders",
        "title": "My orders",
        "description": (
            "The orders sent to this business, soonest slot first. Without "
            "status: the open ones (pending, change_proposed, confirmed, "
            "ready). Pending orders wait for the owner's answer."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {"type": "string", "enum": list(ALL_STATUSES)},
                "limit": {"type": "integer", "minimum": 1, "maximum": LIST_MAX},
                "offset": OFFSET_SCHEMA,
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "get_order",
        "title": "One order",
        "description": "One order of this business: items, slot, totals and notes.",
        "inputSchema": {
            "type": "object",
            "properties": {"order_id": _ORDER_ID},
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "confirm_order",
        "title": "Confirm an order",
        "description": (
            "Confirm a pending order. Preview first (no confirm), show it to "
            "the owner, then call again with confirm=true and the "
            "confirm_token. When a line is an estimate (weighed goods), pass "
            f"final_total_agorot (1 {MARKET.currency_symbol} = 100 agorot): the products alone, the "
            "delivery fee is added to it. For a day order "
            "(time_coordinated true) ask her for the hour and pass "
            "handover_from."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "final_total_agorot": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": MAX_MIN_ORDER_AGOROT,
                    "description": (
                        "The products only, before delivery: the delivery fee "
                        "is added on top of it."
                    ),
                },
                **_HANDOVER,
                **_CONFIRM,
            },
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "decline_order",
        "title": "Decline an order",
        "description": (
            "Decline an order, with an optional note to the customer. Preview "
            "first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"order_id": _ORDER_ID, "note": _NOTE, **_CONFIRM},
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "propose_order_change",
        "title": "Propose a change to an order",
        "description": (
            "Offer the customer another slot, another total, or both, with a "
            "note that explains why (in Hebrew). The customer accepts or "
            "declines on the site. Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "order_id": _ORDER_ID,
                "slot_start": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "ISO 8601 with a time zone offset.",
                },
                "total_agorot": {
                    "type": "integer",
                    "minimum": 0,
                    "maximum": MAX_MIN_ORDER_AGOROT,
                    "description": (
                        "The products only, before delivery: the delivery fee "
                        "is added on top of it."
                    ),
                },
                "note": _NOTE,
                **_HANDOVER,
                **_CONFIRM,
            },
            "required": ["order_id", "note"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

ORDER_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_orders": list_orders,
    "get_order": get_order,
    "confirm_order": tool_confirm_order,
    "decline_order": tool_decline_order,
    "propose_order_change": tool_propose_order_change,
}
