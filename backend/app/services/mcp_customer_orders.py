"""
Module:   mcp_customer_orders
Purpose:  The order tools of the customer MCP server: an AI app a customer
          connected to her own account can list and read her orders, send an
          order, cancel one, and accept a change the business proposed — the
          same moves as «ההזמנות שלי» and the order sheet, through the same
          service functions.
Touches:  product_orders (send writes through services/product_order_create,
          which runs every check the site runs and queues the business's
          message; cancel and accept write through
          services/product_order_actions.py).
Does NOT: check the token (routers/mcp_customer.py, before any tool runs),
          take a user, name or phone as an argument (all three come from the
          connection's account), or prove a phone: only an account whose phone
          is already verified can order from the chat (MEH-3680's codeless
          path); everyone else is sent to the site.
Related:  routers/product_order_buyer.py (the site's routes, the same moves) ·
          services/mcp_owner_orders.py (the owner's tools, same
          preview-and-confirm) · services/mcp_customer_tools.py (registers
          these) · docs/MCP.md «The customer server».
History:  MEH-2109 step 3 (08/12/2026).

Every write is preview-and-confirm, as the consent page promises her:
«שום דבר לא נשלח לפני שתאשרו בשיחה». The first call returns what would
happen and a confirm_token; only a second call with confirm=true, the same
arguments and that token does it. The token is an HMAC over the connection
and the arguments (for a cancel or an answer, also the order and its last
update), with a purpose prefix of its own, so an owner's token never passes
here. A sent order's idempotency key is derived from the token, so an app
that retries a confirm after a lost answer gets the same order back.
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime
from typing import Any, Callable

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.api_errors import detail_code
from app.services.mcp_paging import OFFSET_SCHEMA, next_offset, offset_of
from app.models.product_orders import ProductOrder
from app.models.models import Producer
from app.services.kashrut_claim_words import public_item_name
from app.services.mcp_owner_orders import line_options
from app.schemas.product_order_buy import ORDER_NOTE_MAX, OrderCreateIn, OrderQuoteIn
from app.services import mcp_confirm_token as confirm_token
from app.services import product_order_actions as actions
from app.services import product_order_phone as phone_codes
from app.services import product_daily_stock
from app.services.product_order_handover import change_answer_by  # MEH-4467
from app.services.mcp_directory import ToolInputError, business_by_slug, site_url
from app.services.mcp_orders import _hebrew, _option_ids

# MEH-2109: the owner server's helpers and tool annotations, shared (a write
# tells the other side and cannot be taken back by the tool).
from app.services.mcp_owner_orders import (
    _READ,
    _WRITE,
    _iso_time,
    _known,
    _orders_enabled,
    _shekels,
)
from app.services.product_order_buyer_scope import (
    listed_clause,
    own_orders_clause,
    visible_after_close,
)
from app.services.product_order_create import (
    Checked,
    Created,
    check_order,
    create_order,
)
from app.services.product_order_copy import order_item_text
from app.services.product_order_paid import to_pay_agorot
from app.services.product_order_parcel import PARCEL_LEFT_TEXT, is_parcel
from app.services.product_order_quote import quote_order
from app.services.product_order_state import Actor
from app.services.product_order_views import (
    BUYER_VIEW_AFTER_CLOSE,
    buyer_view,
    buyer_view_expired,
)
from app.services.product_order_views import BUYER_VIEW_LOADS, buyer_views  # MEH-4126
from app.utils.clock import israel_iso, utc_now

logger = logging.getLogger(__name__)

LIST_MAX = 30
_TOKEN_MAX = confirm_token.TOKEN_MAX
_MY_ORDERS = "my-orders"
_SETTINGS = "settings"
# MEH-2109: its own purpose prefix, so an owner's confirm token (same secret,
# "mcp-owner-confirm:") never matches here, nor one of ours there.
_PURPOSE = b"mcp-customer-confirm:"  # see services/mcp_confirm_token.py
_KEY_NAMESPACE = uuid.UUID("5d0c3f61-9a1e-4c55-8f0e-2109c0ffee01")
_LINE_KEYS = frozenset({"product_id", "variant_id", "option_ids", "qty", "note"})
_SEND_KEYS = frozenset(
    {
        "slug",
        "items",
        "fulfilment",
        "slot_start",
        "pickup_location_id",
        "delivery_zone_name",
        "delivery_city",
        "delivery_address",
        "note",
        "age_declared",
    }
)
_CONFIRM_KEYS = frozenset({"confirm", "confirm_token"})
# MEH-4620: her «ההזמנות שלי» words for each status (he.json
# my_orders.status; tests/test_meh4620_customer_mcp.py keeps them equal).
STATUS_HE = {
    "pending": "מחכה לאישור בית העסק",
    "change_proposed": "בית העסק מציע שינוי",
    "confirmed": "אושרה",
    "ready": "מוכנה",
    "handed": "נמסרה",
    "declined": "לא אושרה",
    "cancelled": "בוטלה",
    "expired": "לא נענתה בזמן",
    "no_show": "לא נמסרה",
}


def _status_text(order: Any) -> str:
    status = str(order.status)
    if status == "handed" and is_parcel(order):
        return PARCEL_LEFT_TEXT
    return STATUS_HE.get(status, status)


def _need(ctx: Any, scope: str) -> None:
    if not ctx.session.has_scope(scope):
        raise ToolInputError(
            f"This connection was not given '{scope}'. Ask her to connect again."
        )
    if not _orders_enabled():
        raise ToolInputError("Ordering is not switched on for Mehamakor yet.")


# --- what she sees of an order ------------------------------------------------


def _order_out(
    db: Session, order: ProductOrder, view: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Her view (buyer_view), minus what an AI app needs no copy of: her own
    masked phone and the seller's id number stay on the site. A list passes
    each `view` from buyer_views (MEH-4126)."""
    if view is None:
        view = buyer_view(db, order)
    fee = int(order.delivery_fee_agorot or 0)
    # MEH-4821: no price agreed yet is no sum; «0» read as a free order.
    total = None if view["unpriced"] else to_pay_agorot(order)
    goods = None if total is None else total - fee
    proposal = view.get("proposal")
    return {
        "id": str(order.id),
        "business": view["producer_name"],
        "status": order.status,
        "status_he": "בוטלה כי השינוי שבית העסק הציע לא אושר בזמן"
        if view.get("lapsed_proposal")
        else _status_text(order),
        "tracking_number": view["tracking_number"],  # a parcel that left
        "fulfilment": order.fulfilment,
        "slot_start": _iso_time(view["slot_start"]),
        "slot_end": _iso_time(view["slot_end"]),
        # MEH-4620: a day order, and the hour agreed (or, on a proposal, the
        # hour the business offers).
        "time_coordinated": bool(view["time_coordinated"]),
        "agreed_start": _iso_time(view["handover_start"]),
        "agreed_end": _iso_time(view["handover_end"]),
        "pickup_address": view["pickup_address"],
        "items": [
            {
                "name": line["name"],
                "variant": line["variant_name"],
                "options": line_options(line.get("options")),
                "qty": line["qty"],
                "unit_price": _shekels(line["unit_price_agorot"]),
                "unit_price_agorot": line["unit_price_agorot"],
                "deal_saving_agorot": line.get("discount_agorot", 0),
                "price_is_estimate": bool(line["price_is_estimate"]),
                "note": line["note"],
            }
            for line in view["items"]
        ],
        "total": _shekels(total),
        "total_agorot": total,
        "goods": _shekels(goods),
        "goods_agorot": goods,
        "delivery_fee": _shekels(view["delivery_fee_agorot"]),
        "delivery_fee_agorot": view["delivery_fee_agorot"],
        "is_custom": view["is_custom"],
        # What is left after what the business logged, as her order page says.
        "left_to_pay": _shekels(view["left_to_pay_agorot"]),
        "left_to_pay_agorot": view["left_to_pay_agorot"],
        # MEH-4620: the business's own pay-ahead link, as her orders page shows.
        "prepay_link": view.get("prepay_link"),
        "prepay_timing": view.get("prepay_timing"),
        "can_cancel": view["can_cancel"],
        "pickup_code": view["pickup_code"],
        "business_note": view["business_note"],
        # «כרטיסייה ללקוחות»: her card at this business, as her orders page shows.
        "punch_card": view.get("punch_card"),
        "refund_note": bool(view["refund_note"]),
        "proposal": None
        if proposal is None
        else {
            "slot_start": _iso_time(proposal["slot_start"]),
            "slot_end": _iso_time(proposal["slot_end"]),
            **_offered_total(proposal["total_agorot"], fee),
            "note": proposal["note"],
        },
        "orders_url": site_url(_MY_ORDERS),
    }


def _offered_total(goods: int | None, fee: int) -> dict[str, Any]:
    """The change's new sum with the delivery, as her order page adds it up."""
    total = None if goods is None else int(goods) + fee
    return {"total": _shekels(total), "total_agorot": total}


def _her_order_id(arguments: dict[str, Any]) -> uuid.UUID:
    try:
        return uuid.UUID(str(arguments.get("order_id")))
    except ValueError:
        raise ToolInputError("order_id must be an id from list_my_orders") from None


def _her_order(ctx: Any, order_id: uuid.UUID) -> ProductOrder:
    """One answer for someone else's order and no order at all, as on the
    site (routers/product_order_buyer._own_order, by id)."""
    user = ctx.session.user
    order = (
        ctx.db.query(ProductOrder)
        .filter(ProductOrder.id == order_id, own_orders_clause(user))
        .first()
    )
    if order is None or (
        buyer_view_expired(order, utc_now())
        and not visible_after_close(order, user, by_token=False)
    ):
        raise ToolInputError(f"No order {order_id} on this account.")
    return order  # type: ignore[no-any-return]


# --- read tools ---------------------------------------------------------------


def tool_list_my_orders(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"limit", "offset"})
    _need(ctx, "orders:read")
    limit = arguments.get("limit", 10)
    if (
        not isinstance(limit, int)
        or isinstance(limit, bool)
        or not 1 <= limit <= LIST_MAX
    ):
        raise ToolInputError(f"limit must be a whole number from 1 to {LIST_MAX}")
    offset = offset_of(arguments)
    # REUSES: routers/product_order_buyer.py list_own_orders — the same rows.
    query = ctx.db.query(ProductOrder).filter(
        listed_clause(ctx.session.user, utc_now() - BUYER_VIEW_AFTER_CLOSE)
    )
    total = query.count()
    orders = (
        query.options(*BUYER_VIEW_LOADS)  # MEH-4126
        .order_by(ProductOrder.created_at.desc(), ProductOrder.id)
        .offset(offset)
        .limit(limit)
        .all()
    )
    views = buyer_views(ctx.db, orders)
    return {
        "orders": [
            _order_out(ctx.db, order, view)
            for order, view in zip(orders, views, strict=True)
        ],
        "total": total,
        "shown": len(orders),
        "next_offset": next_offset(offset, len(orders), total),
        "orders_url": site_url(_MY_ORDERS),
    }


def tool_get_my_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, {"order_id"})
    _need(ctx, "orders:read")
    return _order_out(ctx.db, _her_order(ctx, _her_order_id(arguments)))


# --- the confirm token --------------------------------------------------------


def _customer_token(ctx: Any, subject: list[Any]) -> str:
    return confirm_token.issue(_PURPOSE, ctx.session.grant.id, subject)


def _customer_token_ok(ctx: Any, subject: list[Any], token: Any) -> bool:
    return confirm_token.valid(_PURPOSE, ctx.session.grant.id, subject, token)


_STALE = (
    "This confirmation does not match a current preview (the arguments "
    "differ, the order changed, or it is older than 15 minutes). Call again "
    "without confirm to get a new preview, and show it to her."
)


def _confirming(arguments: dict[str, Any]) -> bool:
    confirm = arguments.get("confirm", False)
    if not isinstance(confirm, bool):
        raise ToolInputError("confirm must be true or false")
    return confirm


# --- send_order ---------------------------------------------------------------


def _cart_text(arguments: dict[str, Any], key: str) -> str | None:
    value = arguments.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise ToolInputError(f"{key} must be text")
    return _no_nul(value, key).strip() or None


def _no_nul(value: str, key: str) -> str:
    """A NUL byte passes the schema and crashes at the database write."""
    if "\x00" in value:
        raise ToolInputError(f"{key} has a character that cannot be stored")
    return value


def _cart_line(item: Any) -> dict[str, Any]:
    if not isinstance(item, dict):
        raise ToolInputError("each item must be an object")
    extra = set(item) - _LINE_KEYS
    if extra:
        raise ToolInputError(f"Unknown item field(s): {', '.join(sorted(extra))}")
    line: dict[str, Any] = {
        "product_id": str(item.get("product_id")),
        "qty": item.get("qty"),
    }
    if item.get("variant_id") is not None:
        line["variant_id"] = str(item["variant_id"])
    # MEH-4467: a dish's add-ons, as quote_order takes them (MEH-4572).
    if item.get("option_ids") is not None:
        line["option_ids"] = [str(v) for v in _option_ids(item["option_ids"])]
    if item.get("note") is not None:
        note = item["note"]
        line["note"] = _no_nul(note, "note") if isinstance(note, str) else note
    return line


def _cart_slot(arguments: dict[str, Any]) -> str:
    """A slot without a UTC offset would be read as UTC, two or three hours
    off the slot she picked."""
    value = arguments.get("slot_start")
    try:
        parsed = datetime.fromisoformat(str(value))
    except ValueError:
        raise ToolInputError(
            "slot_start must be a slot start from get_order_menu"
        ) from None
    if parsed.tzinfo is None:
        raise ToolInputError(
            "slot_start needs its UTC offset, as get_order_menu gives it"
        )
    return str(israel_iso(parsed))


def _cart(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    """The arguments in one canonical shape: what is previewed, signed and
    sent are the same dict."""
    items = arguments.get("items")
    if not isinstance(items, list) or not items:
        raise ToolInputError("items must be a non-empty list")
    age = arguments.get("age_declared", False)
    if not isinstance(age, bool):
        raise ToolInputError("age_declared must be true or false")
    producer = business_by_slug(ctx.db, arguments)
    return {
        "producer_id": str(producer.id),
        "business": producer.name,
        "items": [_cart_line(item) for item in items],
        "fulfilment": arguments.get("fulfilment"),
        "slot_start": _cart_slot(arguments),
        "pickup_location_id": _cart_text(arguments, "pickup_location_id"),
        "delivery_zone_name": _cart_text(arguments, "delivery_zone_name"),
        "delivery_city": _cart_text(arguments, "delivery_city"),
        "delivery_address": _cart_text(arguments, "delivery_address"),
        "note": _cart_text(arguments, "note"),
        "age_declared": age,
    }


def _create_body(ctx: Any, cart: dict[str, Any], key: uuid.UUID) -> OrderCreateIn:
    user = ctx.session.user
    fields = {k: v for k, v in cart.items() if k != "business" and v is not None}
    try:
        return OrderCreateIn(
            **fields,
            customer_name=user.name,
            phone=str(user.phone),
            idempotency_key=key,
        )
    except ValidationError as exc:
        first = exc.errors()[0]
        msg = str(first.get("msg", "")).removeprefix("Value error, ")
        where = ".".join(str(p) for p in first.get("loc", ()))
        raise ToolInputError(f"{where}: {msg}" if where else msg) from None


_NEEDS_CODE = (
    "She sent several orders in the last hour, so this one needs a phone "
    "code. Ask her to send it on the business page."
)


def _verified_phone(ctx: Any) -> None:
    if not ctx.session.user.phone_verified:
        raise ToolInputError(
            "Ordering from the chat needs a verified phone on her Mehamakor "
            "account, because the business calls her on it. Ask her to verify "
            f"it once at {site_url(_SETTINGS)}, or to send this order on the "
            "business page."
        )


def _quote(ctx: Any, cart: dict[str, Any]) -> Any:
    body = _create_body(ctx, cart, uuid.uuid4())  # schema check only, never sent
    try:
        return quote_order(
            ctx.db,
            OrderQuoteIn(
                producer_id=body.producer_id,
                items=body.items,
                fulfilment=body.fulfilment,
                delivery_city=body.delivery_city,
            ),
        )
    except HTTPException as exc:
        raise ToolInputError(_hebrew(exc)) from None


def _send_subject(cart: dict[str, Any], quote: Any) -> list[Any]:
    """What her yes covers: the cart and the price she was shown. A price the
    business changes after the preview makes the token stale."""
    return ["send", cart, quote.total_agorot, quote.has_estimate]


def _checked_cart(ctx: Any, cart: dict[str, Any]) -> Checked:
    """MEH-4620: every check sending runs (slot, Shabbat, capacity, the
    city's delivery days, weekday, lead time, daily stock, alcohol, the
    phone's caps), before she is asked to say yes. Nothing is written."""
    try:
        return check_order(
            ctx.db,
            _create_body(ctx, cart, uuid.uuid4()),
            ctx.session.user,
            via_app=ctx.session.grant.client_name,
        )
    except HTTPException as exc:
        if detail_code(exc.detail) == phone_codes.CODE_NEEDED_DETAIL["code"]:
            raise ToolInputError(_NEEDS_CODE) from None
        raise ToolInputError(_hebrew(exc)) from None
    except ToolInputError:
        raise
    except Exception:
        ctx.db.rollback()
        logger.exception("customer MCP order check failed")
        raise ToolInputError(
            "The order could not be checked, and nothing was sent. Try again, "
            "or send it on the business page."
        ) from None


def _preview_lines(checked: Checked, seller: Any = None) -> list[dict[str, Any]]:
    return [
        {
            "text": order_item_text(line, seller=seller),
            "name": line.name
            if seller is None  # the owner's own preview
            else public_item_name(seller, line.name),  # MEH-2572
            "variant": line.variant_name,
            "options": line_options(line.options),
            "qty": line.qty,
            "price_unit": line.price_unit,
            "unit_price": _shekels(line.unit_price_agorot),
            "unit_price_agorot": int(line.unit_price_agorot),
            "deal_saving_agorot": int(line.discount_agorot or 0),
            "price_is_estimate": bool(line.price_is_estimate),
        }
        for line in checked.lines
    ]


def _send_preview(ctx: Any, cart: dict[str, Any]) -> dict[str, Any]:
    quote = _quote(ctx, cart)
    checked = _checked_cart(ctx, cart)
    return {
        "preview": True,
        "applied": False,
        "business": cart["business"],
        "fulfilment": cart["fulfilment"],
        "slot_start": _iso_time(checked.slot_start),
        "slot_end": _iso_time(checked.slot_end),
        "time_coordinated": checked.time_coordinated,
        "place": checked.place_label,
        "items": _preview_lines(
            checked, ctx.db.get(Producer, uuid.UUID(cart["producer_id"]))
        ),
        "customer_name": ctx.session.user.name,
        "goods_ils": quote.subtotal_agorot / 100,
        "goods_agorot": quote.subtotal_agorot,
        "delivery_fee_ils": quote.delivery_fee_agorot / 100,
        "delivery_fee_agorot": quote.delivery_fee_agorot,
        "total_ils": quote.total_agorot / 100,
        "total_agorot": quote.total_agorot,
        "total_is_estimate": quote.has_estimate,
        "will_send": cart,
        "confirm_token": _customer_token(ctx, _send_subject(cart, quote)),
        "next_step": (
            "Show her this order in her language: the business, every item, "
            "the slot, the total, and who confirms it: what get_order_menu's "
            "approval says (some businesses confirm automatically on sending; "
            "the others approve or decline, and may call her on her account "
            "phone). When time_coordinated is true she picked a day only: the "
            "business sets the hour when it confirms. Payment is to "
            "the business, not on Mehamakor. Tell her that who sells, with "
            'the business number, is under "פרטי המוכר" in the order form on '
            "the business page (url in get_order_menu). Every check sending runs has "
            "passed; only a change in the meantime (stock sold, the slot "
            "filled) can still refuse it. Only if she says yes, "
            "call send_order again with the same arguments, confirm=true and "
            "this confirm_token."
        ),
    }


def _create(ctx: Any, cart: dict[str, Any], key: uuid.UUID, quote: Any) -> Created:
    db: Session = ctx.db
    try:
        created = create_order(
            db,
            _create_body(ctx, cart, key),
            ctx.session.user,
            # MEH-2109: which app sent it, in the order's own transaction.
            via_app=ctx.session.grant.client_name,
            # The price her yes covered, read again under the order's locks:
            # a price changed after the re-quote above refuses the order.
            agreed=(quote.subtotal_agorot, quote.delivery_fee_agorot),
        )
    except HTTPException as exc:
        db.rollback()
        if detail_code(exc.detail) == phone_codes.CODE_NEEDED_DETAIL["code"]:
            # MEH-3680: from the 4th order to her phone within an hour the
            # site asks for a code again; the chat cannot take one.
            raise ToolInputError(_NEEDS_CODE) from None
        raise ToolInputError(_hebrew(exc)) from None
    except ToolInputError:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        logger.exception("customer MCP send_order failed")
        raise ToolInputError(
            "The order could not be sent, and nothing was sent. Try again, or "
            "send it on the business page."
        ) from None
    return created


def tool_send_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    _known(arguments, set(_SEND_KEYS | _CONFIRM_KEYS))
    _need(ctx, "orders:write")
    _verified_phone(ctx)
    cart = _cart(ctx, arguments)
    if not _confirming(arguments):
        return _send_preview(ctx, cart)
    token = arguments.get("confirm_token")
    # The same token gives the same key: a retried confirm replays the order
    # (product_order_create._replayed) instead of sending a second one.
    key = uuid.uuid5(_KEY_NAMESPACE, f"{ctx.session.grant.id}:{token}")
    # MEH-4620: the site replays a key for 10 minutes (REPLAY_WINDOW) and a
    # token lives 15; a retry in between got a 409 and the assistant sent
    # the order again. An order this key already made for her is the answer.
    # Looked up before the re-quote: a price changed or a product gone since
    # the order went out must not turn a retry into «not sent» (review 27/12).
    earlier = _sent_with(ctx, key)
    if earlier is not None:
        return _sent_answer(ctx, earlier, already_sent=True)
    # Re-quoted now: a token covers the price she saw, not today's price.
    quote = _quote(ctx, cart)
    if not _customer_token_ok(ctx, _send_subject(cart, quote), token):
        raise ToolInputError(_STALE)
    # MEH-2109 (staging run 13/12): a repeated confirm used to answer exactly
    # like the first one, so the assistant told her «sent» twice. create_order
    # says whether it replayed, decided under its phone lock: a pre-check here
    # would let two concurrent retries both read «not sent yet».
    created = _create(ctx, cart, key, quote)
    ctx.db.refresh(created.order)
    return _sent_answer(ctx, created.order, already_sent=created.replayed)


def _sent_with(ctx: Any, key: uuid.UUID) -> ProductOrder | None:
    return (  # type: ignore[no-any-return]
        ctx.db.query(ProductOrder)
        .filter(
            ProductOrder.idempotency_key == str(key),
            ProductOrder.user_id == ctx.session.user.id,
        )
        .first()
    )


def _sent_answer(ctx: Any, order: ProductOrder, already_sent: bool) -> dict[str, Any]:
    return {
        "preview": False,
        "applied": not already_sent,
        "already_sent": already_sent,
        "order": _order_out(ctx.db, order),
        "next_step": (
            "This confirmation was already used: no new order was sent. The "
            "order it sent earlier is shown with its current status. Tell her "
            "that status, not that it was sent again."
            if already_sent
            else _sent_step(str(order.status))
        ),
    }


def _sent_step(status: str) -> str:
    """What to tell her after sending: the business confirmed it by itself,
    or it waits for the business (the menu's `approval` said which)."""
    if status == "confirmed":
        return (
            "Tell her the order was sent and is already confirmed: the "
            "business confirms orders automatically. She gets a WhatsApp "
            "message, and can follow it in her orders on the site."
        )
    return (
        "Tell her the order was sent and that the business approves or "
        "declines it; she gets a WhatsApp message either way, and can follow "
        "it in her orders on the site."
    )


# --- cancel and accept a change -----------------------------------------------


def _order_move(  # noqa: PLR0913 — a write tool's whole shape
    ctx: Any,
    arguments: dict[str, Any],
    move: str,
    describe: str,
    apply: Callable[[Session, ProductOrder, Actor], ProductOrder],
    refusal: Callable[[Session, ProductOrder, dict[str, Any]], str | None],
) -> dict[str, Any]:
    _known(arguments, {"order_id"} | _CONFIRM_KEYS)
    _need(ctx, "orders:write")
    db: Session = ctx.db
    order = _her_order(ctx, _her_order_id(arguments))

    def subject(o: ProductOrder) -> list[Any]:
        return [move, str(o.id), str(o.status), _iso_time(o.updated_at)]

    if not _confirming(arguments):
        # MEH-4620: no token for a move that cannot happen; she is told why
        # before she is asked to say yes.
        view = buyer_view(db, order)
        why = refusal(db, order, view)
        if why is not None:
            raise ToolInputError(why)
        return {
            "preview": True,
            "applied": False,
            "action": describe,
            "order": _order_out(db, order, view),
            "confirm_token": _customer_token(ctx, subject(order)),
            "next_step": (
                "Show her the order and this action in her language. Only if "
                "she says yes, call again with the same order_id, "
                "confirm=true and this confirm_token. The business is told "
                "as soon as it is done."
            ),
        }
    # Checked under the order's lock, so nothing changes it between the
    # check and the move (the owner's tools do the same).
    try:
        actions.lock_business(db, order.producer_id)
        order = actions.lock_order(db, order.id)
        if not _customer_token_ok(ctx, subject(order), arguments.get("confirm_token")):
            db.rollback()
            raise ToolInputError(_STALE)
        # The site's actor is order.user_id; here it is the account that
        # acts, the same person (also for a guest order matched by phone).
        actor = Actor("customer", ctx.session.user.id)
        done = apply(db, order, actor)
        db.commit()
    except HTTPException as exc:
        db.rollback()
        raise ToolInputError(_hebrew(exc)) from None
    except ToolInputError:
        raise
    except Exception:
        db.rollback()
        logger.exception("customer MCP %s failed on order %s", move, order.id)
        raise ToolInputError(
            "It could not be done, and nothing was changed. Try again, or do "
            "it in her orders on the site."
        ) from None
    db.refresh(done)
    return {
        "preview": False,
        "applied": True,
        "action": describe,
        "order": _order_out(db, done),
    }


def tool_cancel_my_order(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    return _order_move(
        ctx,
        arguments,
        "cancel",
        "Cancel the order",
        lambda db, order, actor: actions.buyer_cancel(db, order.id, actor),
        _cancel_refusal,
    )


def tool_accept_order_change(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
    return _order_move(
        ctx,
        arguments,
        "accept",
        "Accept the change the business proposed",
        lambda db, order, actor: actions.buyer_accept_change(db, order, actor),
        _accept_refusal,
    )


def _cancel_refusal(
    db: Session, order: ProductOrder, view: dict[str, Any]
) -> str | None:
    if view["can_cancel"]:
        return None
    return (
        f"This order cannot be cancelled here now (its status: "
        f"{_status_text(order)}; or it is past the "
        "business's cancellation time). Tell her to contact the business."
    )


def _accept_refusal(
    db: Session, order: ProductOrder, view: dict[str, Any]
) -> str | None:
    if order.status != "change_proposed":
        return "The business has not proposed a change to this order."
    if utc_now() >= change_answer_by(order):  # the rule buyer_accept_change reads
        return "The proposed time has already passed; tell her to contact the business."
    # The same two walls buyer_accept_change raises (MEH-4620 review), so a
    # yes she gives is never refused at the confirm.
    if order.is_custom and not order.proposed_total_agorot:
        return (
            "The business has not set a price for this request yet; "
            "tell her to wait for its price."
        )
    if order.proposed_slot_start is not None:
        try:
            product_daily_stock.refuse_over_limit(
                db,
                order.producer_id,
                list(order.items),
                order.proposed_slot_start,  # type: ignore[arg-type]
                exclude_order=order.id,
            )
        except HTTPException as exc:
            return _hebrew(exc)
    return None


# --- tool definitions ---------------------------------------------------------

_ORDER_ID = {
    "type": "string",
    "maxLength": 36,
    "description": "The order's id, from list_my_orders.",
}
_CONFIRM = {
    "confirm": {
        "type": "boolean",
        "description": "Leave out (or false) to preview. true does it, with confirm_token.",
    },
    "confirm_token": {
        "type": "string",
        "maxLength": _TOKEN_MAX,
        "description": "The confirm_token the preview returned.",
    },
}
_ID = {"type": "string", "maxLength": 36}

ORDER_TOOLS: list[dict[str, Any]] = [
    {
        "name": "list_my_orders",
        "title": "My orders",
        "description": (
            "Her orders on Mehamakor, newest first: business, status, slot, "
            "items and total. Statuses: pending (waits for the business), "
            "change_proposed (the business offers a change; see proposal), "
            "confirmed, ready, handed, declined, cancelled, expired, no_show."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "limit": {"type": "integer", "minimum": 1, "maximum": LIST_MAX},
                "offset": OFFSET_SCHEMA,
            },
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "get_my_order",
        "title": "One of my orders",
        "description": "One of her orders: items, slot, pickup address, totals, notes.",
        "inputSchema": {
            "type": "object",
            "properties": {"order_id": _ORDER_ID},
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _READ,
    },
    {
        "name": "send_order",
        "title": "Send an order",
        "description": (
            "Send an order to a business in her name. Some businesses confirm "
            "at once, others approve each order. Take product, variant and option ids, a slot and its "
            "pickup_location_id or delivery_zone from get_order_menu. First "
            "call without confirm: it sends nothing and returns a preview and "
            "a confirm_token. Show her the preview; only after she agrees, "
            "call again with the same arguments, confirm=true and the token. "
            "Her name and phone come from her account; her phone must be "
            "verified on the site."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {
                "slug": {
                    "type": "string",
                    "maxLength": 120,
                    "description": "The business slug (last part of its URL).",
                },
                "items": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 30,
                    "items": {
                        "type": "object",
                        "properties": {
                            "product_id": _ID,
                            "variant_id": _ID,
                            "option_ids": {  # MEH-4467, as quote_order
                                "type": "array",
                                "maxItems": 40,
                                "items": _ID,
                            },
                            "qty": {"type": "integer", "minimum": 1, "maximum": 99},
                            "note": {"type": "string", "maxLength": 200},
                        },
                        "required": ["product_id", "qty"],
                        "additionalProperties": False,
                    },
                },
                "fulfilment": {"type": "string", "enum": ["pickup", "delivery"]},
                "slot_start": {
                    "type": "string",
                    "maxLength": 40,
                    "description": "A slot start from get_order_menu, with its offset.",
                },
                "pickup_location_id": _ID,
                "delivery_zone_name": {"type": "string", "maxLength": 40},
                "delivery_city": {"type": "string", "maxLength": 100},
                "delivery_address": {"type": "string", "maxLength": 300},
                "note": {"type": "string", "maxLength": ORDER_NOTE_MAX},
                "age_declared": {
                    "type": "boolean",
                    "description": "She said she is 18 or over (alcohol only).",
                },
                **_CONFIRM,
            },
            "required": ["slug", "items", "fulfilment", "slot_start"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "cancel_my_order",
        "title": "Cancel my order",
        "description": (
            "Cancel one of her orders, while the business's cancel cutoff "
            "allows it (can_cancel). Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"order_id": _ORDER_ID, **_CONFIRM},
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
    {
        "name": "accept_order_change",
        "title": "Accept a proposed change",
        "description": (
            "Accept the change the business proposed (another slot or total; "
            "see the order's proposal). To refuse it, she cancels the order. "
            "Preview first, then confirm with the token."
        ),
        "inputSchema": {
            "type": "object",
            "properties": {"order_id": _ORDER_ID, **_CONFIRM},
            "required": ["order_id"],
            "additionalProperties": False,
        },
        "annotations": _WRITE,
    },
]

ORDER_HANDLERS: dict[str, Callable[[Any, dict[str, Any]], dict[str, Any]]] = {
    "list_my_orders": tool_list_my_orders,
    "get_my_order": tool_get_my_order,
    "send_order": tool_send_order,
    "cancel_my_order": tool_cancel_my_order,
    "accept_order_change": tool_accept_order_change,
}
