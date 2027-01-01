"""
Module:   product_order_business
Purpose:  The business's side of on-site ordering: list the orders sent to
          it, and act on one — confirm, decline, propose a change, mark
          ready, hand over, report a no-show, cancel, mark paid (MEH-3962).
Touches:  DB through services/product_order_actions.py. No outbound message.
Does NOT: take a business id from the request: every route works on the
          caller's own business, and another business's order is a 404.
          Does NOT serve an admin acting for a business — the admin screens
          are stage 6 of MEH-3216; the state machine already lets an admin
          make every move a business can.
          Does NOT show the pickup code: the buyer says it, the business
          types it, the server compares.
Related:  app/services/product_order_actions.py (the moves),
          app/services/product_order_views.py (business_view),
          app/services/product_order_guards.py (the flag gate)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3561 (GET /customers);
          MEH-3933 (POST /{id}/repeat/stop); MEH-4033 (GET /{id}/history);
          MEH-4034 (GET /customer-messages); MEH-3962 (POST /{id}/paid,
          GET ?payment=unpaid); MEH-4518 (GET /board: the whole board in one
          read instead of ~15, which a few reloads pushed past 120/minute);
          MEH-4296 (POST /bulk: «אישור» or «מוכנה» on several ticked orders)
          MEH-4296 (POST /sold-out: a product off every open order of a day)
"""

from datetime import UTC, date, datetime, time, timedelta
from typing import Any, Literal, get_args
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from sqlalchemy.orm import Session, selectinload

from app.auth import require_producer
from app.database import get_db
from app.models.models import User
from app.models.product_orders import ProductOrder, ProductOrderItem
from app.api_errors import api_error_detail
from app.rate_limit import limiter
from app.utils.clock import ISRAEL_TZ, utc_now
from app.services.product_order_guards import (
    NO_BUSINESS_DETAIL,
    require_product_orders_enabled,
)
from app.schemas.product_order_buy import (
    BulkActionIn,  # MEH-4296
    BulkActionOut,
    BusinessCustomersOut,
    BusinessOrderOut,
    BusinessOrdersOut,
    ConfirmIn,
    CustomerMessagesOut,
    DeclineIn,
    HandedIn,
    NoteIn,
    OrderHistoryOut,
    PaidIn,
    ProposeChangeIn,
    SeenIn,  # MEH-4858
    SeenOut,
)
from app.services import order_places  # MEH-4205
from app.services import product_order_actions as actions
from app.services import product_options  # MEH-4572 chunk E
from app.schemas.product_order_sold_out import SoldOutIn, SoldOutOut  # MEH-4296
from app.services.product_order_sold_out import check_day, sold_out_for_day  # MEH-4296
from app.services.product_order_customer_messages import customer_messages
from app.services.product_order_customers import (
    customer_no_show_counts,
    customer_order_counts,
    list_customers,
)
from app.services.product_order_history import order_history
from app.services.product_order_paid import only_unpaid, set_order_paid  # MEH-3962
from app.services.product_order_payments import payments_by_order  # MEH-3962
from app.services.product_order_punch import owner_cards
from app.services.product_order_reach import buyers_not_reached
from app.services.product_order_repeat import stop_repeat  # MEH-3933
from app.services.product_order_search import (
    SEARCH_MAX,
    SEARCH_MIN,
    matching_orders,
)  # MEH-4518
from app.services.product_order_state import Actor
from app.services.order_access import OrderAccess, require_order_access, visible_orders
from app.services.product_order_views import business_view
from app.services.producer_queries import get_producer_or_404

router = APIRouter(
    prefix="/producers/me/product-orders",
    tags=["product-orders"],
    dependencies=[Depends(require_product_orders_enabled)],
)

StatusFilter = Literal[
    "pending",
    "confirmed",
    "change_proposed",
    "ready",
    "handed",
    "declined",
    "cancelled",
    "expired",
    "no_show",
]
MAX_PAGE = 50
# The month view shows six calendar weeks at most.
MAX_RANGE_DAYS = 42
_ACTION_LIMIT = "240/hour"
# MEH-4518: what the board shows, as frontend/lib/product-orders.js read it
# with one request per status: every open order (up to 10 pages of 50 each),
# the latest page of each closed status, and every order still owed.
BOARD_OPEN_STATUSES = ("pending", "change_proposed", "confirmed", "ready")
BOARD_DONE_STATUSES = ("handed", "declined", "cancelled", "expired", "no_show")
BOARD_OPEN_CAP = 10 * MAX_PAGE


def _own_order_id(db: Session, order_id: UUID, access: OrderAccess) -> Any:
    """The id, once it is known to be an order the caller may handle.

    MEH-3526: for a staff member that is an order of their business that is
    open or closed in the last 7 days; anything else is the same 404.
    """
    found = visible_orders(
        db.query(ProductOrder.id).filter(ProductOrder.id == order_id), access
    ).first()
    if found is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    return found[0]


def _done(
    db: Session, response: Response, order: ProductOrder, access: OrderAccess
) -> dict[str, Any]:
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return business_view(db, order, owner=access.is_owner)


@router.get("", response_model=BusinessOrdersOut)
@limiter.limit("120/minute")
def list_business_orders(  # noqa: PLR0913 — FastAPI dependencies, not arguments
    request: Request,
    response: Response,
    # MEH-4233: repeatable (?status=a&status=b), so the orders tab reads its
    # open lists in one request and its closed lists in another.
    status_filter: list[StatusFilter] | None = Query(
        default=None, alias="status", max_length=len(get_args(StatusFilter))
    ),
    payment: Literal["unpaid"] | None = Query(default=None),
    # MEH-4233: newest slot first, for «the latest page» of closed orders.
    newest: bool = Query(default=False),
    q: str | None = Query(default=None, min_length=SEARCH_MIN, max_length=SEARCH_MAX),
    limit: int = Query(default=20, ge=1, le=MAX_PAGE),
    offset: int = Query(default=0, ge=0, le=100_000),
    slot_from: date | None = Query(default=None, alias="from"),
    slot_to: date | None = Query(default=None, alias="to"),
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """The business's orders, the soonest slot first (`newest`: the latest).
    `from` / `to` (Israel dates, both ends included) keep the orders whose slot
    starts on those days: the day / week / month view of the board. A search
    (`q`, name or phone) lists every status, the newest slot first (MEH-4518)."""
    query = visible_orders(db.query(ProductOrder), access)
    query = _in_days(query, slot_from, slot_to)
    if q is not None:
        query = matching_orders(query, q)
    if status_filter:
        query = query.filter(ProductOrder.status.in_(status_filter))
    if payment == "unpaid":
        query = only_unpaid(query)
    total = query.count()
    newest_first = newest or q is not None
    slot = (
        ProductOrder.slot_start.desc()
        if newest_first
        else ProductOrder.slot_start.asc()
    )
    made = (
        ProductOrder.created_at.desc()
        if newest_first
        else ProductOrder.created_at.asc()
    )
    orders = (
        query.order_by(slot, made, ProductOrder.id)
        # MEH-4518: the lines and their products in two reads for the page,
        # not one per order and one per product (each line names its photo).
        .options(
            selectinload(ProductOrder.items).selectinload(ProductOrderItem.product)
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
    response.headers["Cache-Control"] = "no-store"
    return {"orders": _views(db, orders, access), "total": total}


def _views(
    # Any, as the list route's query result was: the models are untyped Column
    # attributes, and customer_order_counts takes the phones as plain str.
    db: Session,
    orders: list[Any],
    access: OrderAccess,
) -> list[dict[str, Any]]:
    # MEH-4205: each business's single places, read once, not once per order.
    only: dict[Any, dict[str, str]] = {}
    # Refs MEH-3962: every buyer's order count on this page, in one query.
    phones = [str(order.customer_phone) for order in orders]
    counts = customer_order_counts(db, access.producer_id, phones)
    no_shows = customer_no_show_counts(db, access.producer_id, phones)
    # MEH-3962: the page's payment logs in one query, not one per order.
    paid = payments_by_order(db, (o.id for o in orders))
    punch = owner_cards(db, access.producer_id, phones)
    not_reached = buyers_not_reached(db, orders, utc_now())
    views = []
    for order in orders:
        if order.producer_id not in only:
            only[order.producer_id] = order_places.only_places(db, order.producer)
        views.append(
            business_view(
                db,
                order,
                only[order.producer_id],
                counts=counts,
                no_shows=no_shows,
                payments=paid,
                punch=punch,
                not_reached=not_reached,
                owner=access.is_owner,
            )
        )
    return views


def _with_lines(query: Any) -> Any:
    # The lines (with their products, for the photo, MEH-4518) and the weekly
    # repeat in one read each, not one per order or per product.
    return query.options(
        selectinload(ProductOrder.items).selectinload(ProductOrderItem.product),
        selectinload(ProductOrder.repeat),
    )


@router.get("/board", response_model=BusinessOrdersOut)
@limiter.limit("60/minute")
def order_board(
    request: Request,
    response: Response,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4518: everything the orders tab shows, in one response.

    Every open order, soonest first; the latest page of each closed status;
    and every order still owed (an owed handed order can be older than that
    page). An order in two of these comes once. `total` is how many came.
    """
    soonest = (ProductOrder.slot_start.asc(), ProductOrder.created_at.asc())
    latest = (ProductOrder.slot_start.desc(), ProductOrder.created_at.desc())
    base = visible_orders(db.query(ProductOrder), access)
    picked: list[ProductOrder] = []
    for open_status in BOARD_OPEN_STATUSES:
        picked += (
            _with_lines(base.filter(ProductOrder.status == open_status))
            .order_by(*soonest)
            .limit(BOARD_OPEN_CAP)
            .all()
        )
    for done_status in BOARD_DONE_STATUSES:
        tail = (
            _with_lines(base.filter(ProductOrder.status == done_status))
            .order_by(*latest)
            .limit(MAX_PAGE)
            .all()
        )
        picked += reversed(tail)
    picked += (
        _with_lines(only_unpaid(base)).order_by(*soonest).limit(BOARD_OPEN_CAP).all()
    )
    orders = list({order.id: order for order in picked}.values())  # first place kept
    response.headers["Cache-Control"] = "no-store"
    return {"orders": _views(db, orders, access), "total": len(orders)}


def _in_days(query: Any, slot_from: date | None, slot_to: date | None) -> Any:
    """Orders whose slot starts between two Israel days, both included."""
    if slot_from is None and slot_to is None:
        return query
    # date.max has no next day; nobody books an order in year 9999.
    if (
        slot_from is None
        or slot_to is None
        or slot_to < slot_from
        or slot_to >= date.max
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=api_error_detail(
                "orders_range_invalid",
                "צריך לבחור תאריך התחלה ותאריך סיום, והסיום לא יכול להיות לפני ההתחלה",
            ),
        )
    if (slot_to - slot_from).days >= MAX_RANGE_DAYS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=api_error_detail(
                "orders_range_too_long",
                "אפשר להציג עד {days} ימים בבת אחת",
                days=MAX_RANGE_DAYS,
            ),
        )
    start = israel_midnight_utc(slot_from)
    end = israel_midnight_utc(slot_to + timedelta(days=1))
    return query.filter(ProductOrder.slot_start >= start, ProductOrder.slot_start < end)


def israel_midnight_utc(day: date) -> datetime:
    """00:00 of an Israel day as the naive UTC instant slot_start is stored in."""
    local = datetime.combine(day, time.min, tzinfo=ISRAEL_TZ)
    return local.astimezone(UTC)


@router.get("/customers", response_model=BusinessCustomersOut)
@limiter.limit("30/minute")
def list_business_customers(
    request: Request,
    response: Response,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3561: «הלקוחות שלכם» — one row per customer who ordered."""
    if not user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=NO_BUSINESS_DETAIL
        )
    response.headers["Cache-Control"] = "no-store"
    return {"customers": list_customers(db, user.producer_id)}  # type: ignore[arg-type]


@router.get("/{order_id}/history", response_model=OrderHistoryOut)
@limiter.limit("120/minute")
def get_order_history(
    request: Request,
    response: Response,
    order_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """«היסטוריית ההזמנה» — read when the owner opens it on the order card."""
    own = _own_order_id(db, order_id, access)
    response.headers["Cache-Control"] = "no-store"
    return {"events": order_history(db, own)}


@router.get("/customer-messages", response_model=CustomerMessagesOut)
@limiter.limit("30/minute")
def list_customer_messages(
    request: Request,
    response: Response,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4034: «מה הלקוחות מקבלים» — the messages a customer gets about an
    order, filled in with a sample order. Owner only, like /customers."""
    # REUSES: list_business_customers above — owner-only + Hebrew 404
    producer = get_producer_or_404(db, user.producer_id)
    response.headers["Cache-Control"] = "no-store"
    return {"messages": customer_messages(db, producer)}


def _actor(access: OrderAccess) -> Actor:
    # A staff member moves the order for the business; the log keeps who did it.
    return Actor("business", access.user.id)  # type: ignore[arg-type]


def _bulk_one(
    db: Session, order_id: UUID, action: str, access: OrderAccess
) -> ProductOrder | None:
    """MEH-4296: one ticked order, through the same move as its own button.
    A refusal (a move not open to it now, a price to set after weighing, an
    hour to agree, an order not hers) rolls back this order alone."""
    try:
        with db.begin_nested():
            own = _own_order_id(db, order_id, access)
            if action == "confirm":
                return actions.business_confirm(db, own, _actor(access), None)
            return actions.business_simple_move(db, own, _actor(access), "ready", None)
    except HTTPException:
        return None


# Declared before /{order_id}/… so the path is never read as an order id.
@router.post("/bulk", response_model=BulkActionOut)
@limiter.limit(_ACTION_LIMIT)
def bulk_action(
    request: Request,
    response: Response,
    body: BulkActionIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4296: «אישור» or «מוכנה» on the orders the business ticked. Every
    order sends the same messages its own button would; the ones that could
    not move are counted, not failed."""
    ids = list(dict.fromkeys(body.order_ids))  # a repeated id counts once
    moved = [
        order
        for order_id in ids
        if (order := _bulk_one(db, order_id, body.action, access)) is not None
    ]
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {
        "orders": [business_view(db, o, owner=access.is_owner) for o in moved],
        "skipped": len(ids) - len(moved),
    }


@router.post("/seen", response_model=SeenOut)
@limiter.limit("60/minute")
def mark_seen(
    request: Request,
    response: Response,
    body: SeenIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4858: the board had these pending orders on screen. Stamps the first
    time only, and only orders this caller may handle; an admin never reaches
    here (require_order_access), so her look is not the business's."""
    mine = visible_orders(db.query(ProductOrder.id), access).filter(
        ProductOrder.id.in_(set(body.order_ids)),
        ProductOrder.status == "pending",
        ProductOrder.seen_at.is_(None),
    )
    ids = [row[0] for row in mine.all()]  # at most BULK_ORDERS_MAX
    seen = (
        db.query(ProductOrder)
        .filter(
            ProductOrder.id.in_(ids),
            ProductOrder.status == "pending",
            ProductOrder.seen_at.is_(None),
        )
        .update(
            {
                ProductOrder.seen_at: utc_now(),
                # A look changes nothing in the order: onupdate would move
                # updated_at, which the AI assistants' confirm tokens are bound to.
                ProductOrder.updated_at: ProductOrder.updated_at,
            },
            synchronize_session=False,
        )
        if ids
        else 0
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return {"seen": seen}


@router.post("/{order_id}/confirm", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def confirm_order(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: ConfirmIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    own = _own_order_id(db, order_id, access)
    order = actions.business_confirm(
        db,
        own,
        _actor(access),
        body.final_total_agorot,
        (body.handover_from, body.handover_to),  # MEH-4012
    )
    return _done(db, response, order, access)


@router.post("/{order_id}/propose-change", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def propose_order_change(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: ProposeChangeIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    own = _own_order_id(db, order_id, access)
    order = actions.business_propose_change(
        db,
        own,
        _actor(access),
        body.slot_start,
        body.total_agorot,
        body.note,
        (body.handover_from, body.handover_to),
    )
    return _done(db, response, order, access)


@router.post("/{order_id}/handed", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def hand_order_over(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: HandedIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    own = _own_order_id(db, order_id, access)
    order = actions.business_hand_over(db, own, _actor(access), body.pickup_code)
    return _done(db, response, order, access)


@router.post("/{order_id}/no-show", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def report_no_show(
    request: Request,
    response: Response,
    order_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    own = _own_order_id(db, order_id, access)
    return _done(
        db, response, actions.business_no_show(db, own, _actor(access)), access
    )


@router.post("/{order_id}/undo-no-show", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def undo_no_show(
    request: Request,
    response: Response,
    order_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4770: a no-show marked by mistake; the order opens again."""
    own = _own_order_id(db, order_id, access)
    return _done(
        db, response, actions.business_undo_no_show(db, own, _actor(access)), access
    )


def _simple_move(  # noqa: PLR0913 — the arguments of the routes above, passed on whole
    response: Response,
    order_id: UUID,
    body: NoteIn,
    access: OrderAccess,
    db: Session,
    to_status: str,
) -> Any:
    own = _own_order_id(db, order_id, access)
    order = actions.business_simple_move(db, own, _actor(access), to_status, body.note)
    return _done(db, response, order, access)


# decline, ready, cancel: one shape — a move with an optional note. Written as
# three decorated routes, not a loop, so scripts/check_api_contract.py can see
# them (it reads decorators; MEH-3316 call site frontend/lib/product-orders.js).
@router.post("/{order_id}/decline", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def decline_order(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: DeclineIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    own = _own_order_id(db, order_id, access)
    order = actions.business_simple_move(db, own, _actor(access), "declined", body.note)
    # MEH-4572 chunk E: what ran out is marked «אזל» in the same commit. The
    # menu is the owner's: a staff member's decline marks nothing (her own
    # stock switches need the owner's sign-in too).
    if access.is_owner:
        product_options.mark_order_sold_out(
            db, order, body.sold_out_product_ids, body.sold_out_option_ids
        )
    return _done(db, response, order, access)


@router.post("/{order_id}/ready", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def ready_order(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: NoteIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    return _simple_move(response, order_id, body, access, db, "ready")


@router.post("/{order_id}/cancel", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def cancel_order(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: NoteIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    return _simple_move(response, order_id, body, access, db, "cancelled")


@router.post("/{order_id}/repeat/stop", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def stop_order_repeat(
    request: Request,
    response: Response,
    order_id: UUID,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3933: no new order from this order's weekly repeat. The orders
    already made from it stay as they are."""
    own = _own_order_id(db, order_id, access)
    order = db.get(ProductOrder, own)
    assert order is not None  # _own_order_id found it
    stop_repeat(db, order, "business")
    return _done(db, response, order, access)


@router.post("/{order_id}/paid", response_model=BusinessOrderOut)
@limiter.limit(_ACTION_LIMIT)
def mark_order_paid(  # noqa: PLR0913 — slowapi needs request; FastAPI injects access and db
    request: Request,
    response: Response,
    order_id: UUID,
    body: PaidIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3962: the business got the money (or takes the mark back). Its own
    record; the site moves no money."""
    own = _own_order_id(db, order_id, access)
    return _done(db, response, set_order_paid(db, own, body.paid), access)


# MEH-4296: «נגמר» for a day, from «מה להכין». Every open order of that day
# loses the product; one that held only it is closed with the usual message.
@router.post("/sold-out", response_model=SoldOutOut)
@limiter.limit(_ACTION_LIMIT)
def sold_out_day(
    request: Request,
    response: Response,
    body: SoldOutIn,
    access: OrderAccess = Depends(require_order_access),
    db: Session = Depends(get_db),
) -> Any:
    check_day(body.day)
    # MEH-4875: the switch was turned with the whole day, not again per order.
    marks = access.is_owner and body.order_id is None
    result = sold_out_for_day(
        db,
        access.producer_id,
        body.product_id,
        body.day,
        _actor(access),
        mark_product=marks,
        scope=access.scope,
        only=body.order_id,  # MEH-4875
    )
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    owner = access.is_owner
    return {
        "changed": [business_view(db, o, owner=owner) for o in result.changed],
        "closed": [business_view(db, o, owner=owner) for o in result.closed],
        "skipped": result.skipped,
        "asked": [business_view(db, o, owner=owner) for o in result.asked],
        "emailed": result.emailed,
        "marked": marks,
    }
