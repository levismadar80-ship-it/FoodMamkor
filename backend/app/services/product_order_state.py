"""
Module:   product_order_state
Purpose:  The one place an on-site order changes status. It says which moves
          are allowed, who may make each one, and writes the log row for every
          move it makes.
Touches:  DB tables product_orders (status, the four timestamps and
          prepay_timing) and product_order_events (one row per transition).
          It does not commit — the caller owns the transaction.
Does NOT: send any message, check who owns the order, or create an order.
          Ownership is the route's job (the house IDOR rule). Every move does
          WRITE the messages it owes, through product_order_outbox.on_status,
          in the caller's transaction (MEH-3296); the dispatcher sends them.
Related:  app/models/product_orders.py (PRODUCT_ORDER_STATUSES, the tables),
          tests/test_meh3218_product_orders.py (the full transition matrix)
History:  MEH-3218 (creation; stage 1 of MEH-3216); MEH-3263 (the system may
          cancel an open order: account deletion); MEH-4770 (undo a no_show)
"""

from dataclasses import dataclass
from datetime import timedelta
from typing import Any, Final
from uuid import UUID

from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.models.product_orders import (
    PRODUCT_ORDER_ACTORS,
    PRODUCT_ORDER_STATUSES,
    ProductOrder,
    ProductOrderEvent,
)
from app.models.models import Producer
from app.schemas.payment_link import reservation_timing
from app.services import product_order_no_show_email as no_show_email
from app.services import product_order_moved as moved
from app.services import product_order_outbox as outbox
from app.utils.clock import utc_now

# from_status -> to_status -> who may do it.
#
# Read it as the order's life: the buyer sends a request (pending); the
# business confirms it, proposes a change or declines; a confirmed order is
# made ready and handed over. Every other end — cancelled, expired, no_show,
# declined — is terminal, and so is handed. One correction lives outside the
# table: a mistaken no_show is undone by reopen_no_show (MEH-4770).
#
# `admin` may make any move a `business` may: the admin override of the house
# ownership rule, applied to the state machine too. `system` is the scheduler
# (auto-confirm, the 24-hour expiry) — it never acts for a person. MEH-3263:
# it may also cancel any open order, for two reasons: the buyer deleted her
# account (services/product_order_privacy.py), which must not wait for a
# business to release a packed order; and (MEH-3768) the business was taken
# off the site, which closes the orders it never accepted
# (services/product_order_actions.py::release_unaccepted_orders).
_BUSINESS: Final = frozenset({"business", "admin"})
_CUSTOMER: Final = frozenset({"customer"})
_SYSTEM: Final = frozenset({"system"})

TRANSITIONS: Final[dict[str, dict[str, frozenset[str]]]] = {
    "pending": {
        "confirmed": _BUSINESS | _SYSTEM,
        "change_proposed": _BUSINESS,
        "declined": _BUSINESS,
        "cancelled": _CUSTOMER | _SYSTEM,
        "expired": _SYSTEM,
    },
    "change_proposed": {
        "confirmed": _CUSTOMER,
        "cancelled": _CUSTOMER | _BUSINESS | _SYSTEM,
        "expired": _SYSTEM,
    },
    "confirmed": {
        "ready": _BUSINESS,
        "handed": _BUSINESS,
        "cancelled": _CUSTOMER | _BUSINESS | _SYSTEM,
        "no_show": _BUSINESS,
    },
    "ready": {
        "handed": _BUSINESS,
        "cancelled": _BUSINESS | _SYSTEM,
        "no_show": _BUSINESS,
    },
    "handed": {},
    "declined": {},
    "cancelled": {},
    "expired": {},
    "no_show": {},
}

TERMINAL_STATUSES: Final = frozenset(
    status for status, moves in TRANSITIONS.items() if not moves
)

# MEH-4770: the statuses reopen_no_show may return an order to.
_MARKED_NO_SHOW_FROM: Final = frozenset(
    status for status, moves in TRANSITIONS.items() if "no_show" in moves
)

# The name an order keeps once its buyer deleted her account
# (product_order_privacy.release_buyer_orders).
DELETED_BUYER_NAME: Final = "חשבון שנמחק"
#: MEH-4876: whoever received a gift never signed up here, so nobody has to ask:
#: retention_purge erases them this long after the order ended.
GIFT_RECIPIENT_RETENTION: Final = timedelta(days=30)

INVALID_TRANSITION_DETAIL: Final = api_error_detail(
    "order_move_not_possible", "אי אפשר לבצע את הפעולה הזאת במצב הנוכחי של ההזמנה"
)
# MEH-4034: a delivery goes from «אושרה» straight to «נמסרה ללקוח»; «ready» says
# «מוכנה לאיסוף» to the buyer, so it is refused for a delivery whoever asks.
# MEH-1943: names two buttons, so the copy lives in he.json.
READY_NOT_FOR_DELIVERY_DETAIL: Final = api_error_detail(
    "order_ready_not_for_delivery",
    'בהזמנה במשלוח אין שלב "מוכנה לאיסוף". כשההזמנה נמסרה, לוחצים "נמסרה ללקוח".',
)
ACTOR_NOT_ALLOWED_DETAIL: Final = api_error_detail(
    "order_move_not_allowed", "אין הרשאה לבצע את הפעולה הזאת בהזמנה"
)


@dataclass(frozen=True)
class Actor:
    """Who is making the move: one of PRODUCT_ORDER_ACTORS, and the account
    behind it when there is one (a guest buyer and the scheduler have none)."""

    kind: str
    user_id: UUID | None = None


SYSTEM: Final = Actor("system")


class InvalidTransition(Exception):
    """The move is not in TRANSITIONS, or this actor may not make it.

    Carries a Hebrew `detail` so the route can answer 409 (a move that does not
    exist from this status) or 403 (a move that exists, for someone else)
    without composing copy of its own.
    """

    def __init__(
        self, detail: str | dict[str, Any], *, forbidden: bool = False
    ) -> None:
        super().__init__(detail)
        self.detail = detail
        self.forbidden = forbidden


def _stamp(order: ProductOrder, to_status: str) -> None:
    """The timestamp columns that mirror a status, so a list query can sort and
    filter without joining the event log."""
    now = utc_now()
    if to_status == "confirmed":
        order.confirmed_at = now  # type: ignore[assignment]
    elif to_status == "handed":
        order.handed_at = now  # type: ignore[assignment]
    if to_status in TERMINAL_STATUSES:
        order.closed_at = now  # type: ignore[assignment]


def _keep_payment_terms(db: Session, order: ProductOrder) -> None:
    """Write on the order how the business takes its money today: from here on
    the buyer is asked to pay, and a later change of the setting must not hide
    that she may have. An order is confirmed once, so this is written once."""
    info = (
        db.query(Producer.payment_info)
        .filter(Producer.id == order.producer_id)
        .scalar()
    )
    order.prepay_timing = reservation_timing(info)  # type: ignore[assignment]


def apply_transition(
    db: Session,
    order: ProductOrder,
    to_status: str,
    actor: Actor,
    note: str | None = None,
) -> ProductOrderEvent:
    """Move `order` to `to_status` and log it. Raises InvalidTransition.

    The caller must hold the order row locked (`with_for_update`) when two
    people can act on it at once — a business confirming while the buyer
    cancels — and must commit. Nothing here commits or locks.
    """
    if (
        to_status not in PRODUCT_ORDER_STATUSES
        or actor.kind not in PRODUCT_ORDER_ACTORS
    ):
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    from_status = str(order.status)
    allowed = TRANSITIONS.get(from_status, {}).get(to_status)
    if allowed is None:
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    if actor.kind not in allowed:
        raise InvalidTransition(ACTOR_NOT_ALLOWED_DETAIL, forbidden=True)
    # MEH-4293: a parcel, like a delivery, goes from confirmed to handed (sent).
    if to_status == "ready" and str(order.fulfilment) in ("delivery", "shipping"):
        raise InvalidTransition(READY_NOT_FOR_DELIVERY_DETAIL)

    order.status = to_status  # type: ignore[assignment]
    _stamp(order, to_status)
    if from_status == "change_proposed" and to_status != "confirmed":
        # MEH-4821: the hour came with the proposal (a day order), and nobody
        # accepted it. Dropped here, before the messages below are written.
        order.handover_start = None  # type: ignore[assignment]  # an untyped Column
        order.handover_end = None  # type: ignore[assignment]  # an untyped Column
    if to_status == "confirmed":
        _keep_payment_terms(db, order)
    # MEH-4467: a request to move it waits only while confirmed.
    moved.forget_request(order)
    event = ProductOrderEvent(
        order_id=order.id,
        from_status=from_status,
        to_status=to_status,
        actor=actor.kind,
        actor_user_id=actor.user_id,
        note=note,
    )
    db.add(event)
    # MEH-3296: the messages this move owes, in the same transaction.
    outbox.on_status(db, order, to_status, actor.kind, note, from_status=from_status)
    if to_status == "no_show":
        no_show_email.owe_no_show(db, order)  # MEH-3180
    return event


def reopen_no_show(db: Session, order: ProductOrder, actor: Actor) -> ProductOrderEvent:
    """MEH-4770: undo a «no_show» the business marked by mistake: the order
    goes back to the status it was marked from, and the log keeps both rows.

    Its own function and not a row in TRANSITIONS, on purpose: there, the
    ordinary «confirm» and «ready» moves would reach a closed order too, and
    each would write the buyer a message she already got. A correction owes
    no message and does not restamp `confirmed_at`. Like apply_transition: the
    caller holds the row locked and commits.
    """
    if str(order.status) != "no_show":
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    # A buyer who deleted her account has no open orders; undo must not make one.
    if order.customer_name == DELETED_BUYER_NAME and not order.customer_phone:
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    if actor.kind not in _BUSINESS:
        raise InvalidTransition(ACTOR_NOT_ALLOWED_DETAIL, forbidden=True)
    marked_from = (
        db.query(ProductOrderEvent.from_status)
        .filter(
            ProductOrderEvent.order_id == order.id,
            ProductOrderEvent.to_status == "no_show",
        )
        .order_by(ProductOrderEvent.created_at.desc())
        .limit(1)
        .scalar()
    )
    if marked_from not in _MARKED_NO_SHOW_FROM:
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    order.status = marked_from
    order.closed_at = None  # type: ignore[assignment]
    no_show_email.forget_no_show(db, order)  # MEH-3180: a later mark owes its own
    event = ProductOrderEvent(
        order_id=order.id,
        from_status="no_show",
        to_status=marked_from,
        actor=actor.kind,
        actor_user_id=actor.user_id,
    )
    db.add(event)
    return event


def record_created(db: Session, order: ProductOrder, actor: Actor) -> ProductOrderEvent:
    """The first log row of an order: nothing -> pending.

    An order is born pending and nowhere else; anything further is a move, and
    moves go through apply_transition so they are checked and logged as such.
    """
    if str(order.status) != "pending":
        raise InvalidTransition(INVALID_TRANSITION_DETAIL)
    event = ProductOrderEvent(
        order_id=order.id,
        from_status=None,
        to_status=str(order.status),
        actor=actor.kind,
        actor_user_id=actor.user_id,
    )
    db.add(event)
    outbox.on_status(db, order, "pending", actor.kind, None)
    return event
