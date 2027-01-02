"""
Module:   product_order_buyer
Purpose:  The buyer's side of on-site ordering: ask for a phone code, send an
          order, read its status, cancel it, accept a change the business
          proposed, thank the business privately once the order was handed
          over, ask for another time or address after the confirmation
          (MEH-4467), and list one's own orders when logged in.
Touches:  DB through the product_order_* services. Sends ONE outbound
          message: the WhatsApp authentication template with the phone code.
Does NOT: take the status token in a URL — it travels in the POST body, and
          every answer that shows an order carries `Cache-Control: no-store`.
          Does NOT tell a blocked phone from a free one when a code is asked
          for; the block is only stated when an order is sent with a proven
          phone.
          Does NOT notify the business of a new order (stage 3 of MEH-3216).
Related:  app/services/product_order_create.py, product_order_actions.py,
          product_order_phone.py, product_order_views.py;
          app/services/product_order_guards.py (the flag gate)
History:  MEH-3263 (creation; stage 2b of MEH-3216); MEH-3933
          (POST /product-orders/status/repeat/stop); MEH-4390
          (POST /product-orders/custom); MEH-3684
          (POST /product-orders/phone-known, the device cookie); MEH-4867
          (POST /product-orders/status/thank)
"""

import logging
from typing import Any

from app import pricing  # MEH-3180
from app.api_errors import api_error_detail
from app.auth import get_current_user, get_current_user_optional
from app.database import get_db
from app.models.models import Producer, User
from app.models.product_orders import ProductOrder
from app.rate_limit import limiter
from app.schemas.product_order_buy import (
    AskChangeIn,
    BuyerOrderOut,
    BuyerOrdersOut,
    BuyerRefIn,
    BuyerReportIn,
    ChangeOptionsOut,
    OrderCreatedOut,
    OrderCreateIn,
    OrderQuoteIn,
    OrderQuoteOut,
    PhoneCodeIn,
    PhoneKnownIn,
    PhoneKnownOut,
)
from app.schemas.product_order_custom import CustomRequestIn
from app.services import product_order_actions as actions
from app.services import product_order_device as order_device  # MEH-3684
from app.services import product_order_phone as phone_codes
from app.services import whatsapp
from app.services.buyer_language import SiteLocale, known_language  # MEH-4467
from app.services.human_check import require_human  # MEH-4467
from app.services.one_time_secret import token_hash
from app.services.phone_code_send import _otp_test_code_for, _send_whatsapp_otp
from app.services.product_order_buyer_answer import record_answer  # MEH-3180
from app.services.product_order_move_request import (  # MEH-4467
    ask_change,
    change_options,
)
from app.services.product_order_buyer_scope import (
    listed_clause,
    own_orders_clause,
    visible_after_close,
)
from app.services.product_order_create import create_order, guest_device_proves
from app.services.product_order_custom import create_custom_request  # MEH-4390
from app.services.product_order_guards import (
    order_settings,
    require_product_orders_enabled,
)
from app.services.product_order_menu import is_test_run, not_taking_detail, takes_orders
from app.services.product_order_quote import quote_order
from app.services.product_order_repeat import stop_repeat  # MEH-3933
from app.services.product_order_state import Actor
from app.services.product_order_thanks import send_thanks  # MEH-4867
from app.services.product_order_views import (
    BUYER_VIEW_AFTER_CLOSE,
    BUYER_VIEW_LOADS,
    buyer_view,
    buyer_view_expired,
    buyer_views,
)
from app.utils.clock import utc_now
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

log = logging.getLogger(__name__)

router = APIRouter(tags=["product-orders"])

NOT_FOUND_DETAIL = api_error_detail("route_not_found", "לא נמצא")
CODE_SENT_DETAIL = "קוד נשלח"
MAX_OWN_ORDERS = 50

_GATE = [Depends(require_product_orders_enabled)]


def _private(response: Response) -> None:
    """An order page holds a name, a city and a pickup code: no cache keeps it."""
    response.headers["Cache-Control"] = "no-store"


# MEH-3263: 5, not 10 — every call may message a stranger's phone, and the
# site-wide ceiling is shared by every buyer.
@router.post("/product-orders/phone-code", dependencies=_GATE)
@limiter.limit("5/hour")
def send_order_phone_code(
    request: Request,
    body: PhoneCodeIn,
    locale: SiteLocale = None,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    """Send a six-digit code to the phone a buyer wants to order with.

    Only for a business that takes orders now, so the route cannot be used to
    message phones at will. Fails closed: with WhatsApp not configured there
    is no way to prove a phone, so there is no order.
    """
    phone = phone_codes.canonical_phone(body.phone)
    # REUSES: backend/app/routers/producer_me.py::send_phone_otp — the same
    # test-number path (MEH-2231) and the same template sender (MEH-754).
    test_code = _otp_test_code_for(body.phone)
    # MEH-4467: before the first query, so no database connection waits for
    # Cloudflare. A test number sends nothing.
    if test_code is None:
        require_human(request, "order_phone_code")
    producer = db.query(Producer).filter(Producer.id == body.producer_id).first()
    row = order_settings(db, body.producer_id)
    if not takes_orders(producer, row, user):
        raise HTTPException(  # MEH-4467: says why, for a business on the site
            status_code=status.HTTP_404_NOT_FOUND,
            detail=not_taking_detail(producer, user, NOT_FOUND_DETAIL),
        )
    if test_code is None and not whatsapp.is_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=phone_codes.CODES_UNAVAILABLE_DETAIL,
        )
    code = phone_codes.issue_code(db, phone, fixed_code=test_code)
    if test_code is None:
        # MEH-2952: takes_orders() refuses a test business to everyone but
        # an admin, whose own code does go out; the flag is passed so the
        # send layer holds this site too.
        test_cause = bool(
            producer is not None
            and producer.is_test
            and not is_test_run(producer, user)
        )
        try:
            _send_whatsapp_otp(
                f"+{phone}",
                code,
                test_cause=test_cause,
                language=known_language(locale),
            )
        except HTTPException:
            # As issue_claim_code: an outage must not use up her codes.
            phone_codes.forget_code(db, phone, code)
            raise
    else:
        log.warning(
            "product orders: OTP test mode, fixed code issued, WhatsApp "
            "suppressed (producer_id=%s)",
            body.producer_id,
        )
    return {"detail": CODE_SENT_DETAIL}


@router.post(
    "/product-orders/phone-known", response_model=PhoneKnownOut, dependencies=_GATE
)
@limiter.limit("60/minute")
def phone_known(
    request: Request,
    response: Response,
    body: PhoneKnownIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3684: may this browser order to this phone without a code? Answers
    from the caller's own cookie, so it says nothing about any other phone.
    A read, sent as POST so the phone stays out of the URL."""
    _private(response)
    phone = phone_codes.canonical_phone(body.phone)
    device = request.cookies.get(order_device.COOKIE)
    return {"known": guest_device_proves(db, user, device, phone)}


@router.post(
    "/product-orders",
    response_model=OrderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=_GATE,
)
@limiter.limit("20/hour")
def send_order(  # noqa: PLR0913 — FastAPI injects each of them
    request: Request,
    response: Response,
    body: OrderCreateIn,
    locale: SiteLocale = None,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """Send an order request. The phone is proved with a code, except for a
    logged-in buyer ordering to her own verified account phone (MEH-3680) and
    a guest whose browser proved this phone in the last 30 days (MEH-3684)."""
    device = request.cookies.get(order_device.COOKIE)
    created = create_order(
        db, body, user, device=device, buyer_locale=known_language(locale)
    )
    if created.guest_proof_id is not None:
        order_device.remember(response, created.guest_proof_id)
    _private(response)
    return {**buyer_view(db, created.order), "status_token": created.status_token}


@router.post(
    "/product-orders/custom",
    response_model=OrderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=_GATE,
)
@limiter.limit("20/hour")
def send_custom_request(  # noqa: PLR0913 — FastAPI injects each of them
    request: Request,
    response: Response,
    body: CustomRequestIn,
    locale: SiteLocale = None,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4390: a custom request («בקשה להזמנה אישית»). The same phone proof,
    caps and status token as an order; the business answers with a price."""
    device = request.cookies.get(order_device.COOKIE)
    created = create_custom_request(db, body, user, device, known_language(locale))
    if created.guest_proof_id is not None:
        order_device.remember(response, created.guest_proof_id)
    _private(response)
    return {**buyer_view(db, created.order), "status_token": created.status_token}


@router.post("/product-orders/quote", response_model=OrderQuoteOut, dependencies=_GATE)
@limiter.limit("60/minute")
def quote_order_route(
    request: Request,
    response: Response,
    body: OrderQuoteIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3216 stage 5c: the goods, the delivery fee and the total before
    the buyer sends. Writes nothing; refuses as the order route would."""
    _private(response)
    return quote_order(db, body, buyer=user)


def _own_order(db: Session, body: BuyerRefIn, user: User | None) -> ProductOrder:
    """The order this caller may act on: by her token, or — logged in — by id
    among her own. One 404 for everything else, so neither a token nor an id
    can be probed. A month after the order closed only her own account's
    order still answers, and only by id (MEH-4122)."""
    order = None
    if body.token is not None:
        order = (
            db.query(ProductOrder)
            .filter(ProductOrder.status_token_hash == token_hash(body.token))
            .first()
        )
    elif body.order_id is not None and user is not None:
        # MEH-4070: also a guest order placed to her verified phone.
        order = (
            db.query(ProductOrder)
            .filter(ProductOrder.id == body.order_id, own_orders_clause(user))
            .first()
        )
    # MEH-4122: her own account's order still answers by id once the window
    # passed; a token or a phone-matched guest order does not.
    if order is None or (
        buyer_view_expired(order, utc_now())
        and not visible_after_close(order, user, by_token=body.token is not None)
    ):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    return order


def _buyer(order: ProductOrder) -> Actor:
    return Actor("customer", order.user_id)


@router.post("/product-orders/status", response_model=BuyerOrderOut, dependencies=_GATE)
@limiter.limit("60/minute")
def read_order_status(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """A read, sent as POST so the token stays out of the URL."""
    order = _own_order(db, body, user)
    _private(response)
    return buyer_view(db, order)


@router.post(
    "/product-orders/status/cancel", response_model=BuyerOrderOut, dependencies=_GATE
)
@limiter.limit("30/hour")
def cancel_own_order(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    order = _own_order(db, body, user)
    order = actions.buyer_cancel(db, order.id, _buyer(order))
    db.commit()
    _private(response)
    return buyer_view(db, order)


@router.post(
    "/product-orders/status/accept-change",
    response_model=BuyerOrderOut,
    dependencies=_GATE,
)
@limiter.limit("30/hour")
def accept_proposed_change(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    order = _own_order(db, body, user)
    order = actions.buyer_accept_change(db, order, _buyer(order))
    db.commit()
    _private(response)
    return buyer_view(db, order)


@router.post(
    "/product-orders/status/change-options",
    response_model=ChangeOptionsOut,
    dependencies=_GATE,
)
@limiter.limit("60/hour")
def own_change_options(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4467: what this buyer can ask to change in a confirmed order."""
    order = _own_order(db, body, user)
    _private(response)
    return change_options(db, order)


@router.post(
    "/product-orders/status/ask-change",
    response_model=BuyerOrderOut,
    dependencies=_GATE,
)
@limiter.limit("30/hour")
def ask_to_change_own_order(
    request: Request,
    response: Response,
    body: AskChangeIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4467: the order stays as it is until the business answers."""
    order = _own_order(db, body, user)
    order = ask_change(db, order.id, body.slot_start, body.delivery_address)
    db.commit()
    _private(response)
    return buyer_view(db, order)


@router.post(
    "/product-orders/status/report", response_model=BuyerOrderOut, dependencies=_GATE
)
@limiter.limit("30/hour")
def report_own_order(
    request: Request,
    response: Response,
    body: BuyerReportIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3180: what happened with the order, in the buyer's words."""
    if not pricing.BUYER_REPORTS_OPEN:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=actions.NOT_FOUND_DETAIL
        )
    order = _own_order(db, body, user)
    order = record_answer(db, order.id, body.answer)
    db.commit()
    _private(response)
    return buyer_view(db, order)


@router.post(
    "/product-orders/status/thank", response_model=BuyerOrderOut, dependencies=_GATE
)
@limiter.limit("30/hour")
def thank_for_own_order(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-4867: a private thank-you to the business, once per order."""
    order = _own_order(db, body, user)
    order = send_thanks(db, order.id)
    db.commit()
    _private(response)
    return buyer_view(db, order)


@router.get(
    "/users/me/product-orders", response_model=BuyerOrdersOut, dependencies=_GATE
)
@limiter.limit("60/minute")
def list_own_orders(
    request: Request,
    response: Response,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    """The logged-in buyer's orders, newest first.

    MEH-3525: an order closed more than BUYER_VIEW_AFTER_CLOSE ago is left out,
    because its page (`_own_order`) answers 404 by then and the row would be a
    dead link. MEH-4122: except an order she placed signed in, which stays
    listed and readable by id for good (`listed_clause`).
    """
    shown_since = utc_now() - BUYER_VIEW_AFTER_CLOSE
    orders = (
        # MEH-4070: + guest orders on her verified phone
        db.query(ProductOrder)
        .filter(listed_clause(user, shown_since))
        .options(*BUYER_VIEW_LOADS)  # MEH-4126
        .order_by(ProductOrder.created_at.desc())
        .limit(MAX_OWN_ORDERS)
        .all()
    )
    _private(response)
    # MEH-4126: one read per table for the whole list, not 5-7 per order.
    return {"orders": buyer_views(db, orders)}


@router.post(
    "/product-orders/status/repeat/stop",
    response_model=BuyerOrderOut,
    dependencies=_GATE,
)
@limiter.limit("30/hour")
def stop_own_repeat(
    request: Request,
    response: Response,
    body: BuyerRefIn,
    user: User | None = Depends(get_current_user_optional),
    db: Session = Depends(get_db),
) -> Any:
    """MEH-3933: stop the weekly repeat this order belongs to."""
    order = _own_order(db, body, user)
    stop_repeat(db, order, "customer")
    db.commit()
    _private(response)
    return buyer_view(db, order)
