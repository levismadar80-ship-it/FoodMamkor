"""
Module:   producer_me_order_destinations
Purpose:  The owner's own order destinations (ADR-045 phase 2): list, add,
          remove, and a fresh confirmation code; plus the public POST the
          email confirmation page sends.
Touches:  producer_order_destinations.
Does NOT: let an owner add a destination that receives orders at once: an
          owner's add waits until the person on it confirms
          (services/order_destination_verify.py). Does NOT reach another
          business: the business is read from the caller's token, never from
          a path or body id, and a destination id is looked up inside it.
Related:  routers/admin_order_destinations.py (the admin twin, attested) ·
          services/order_destinations.py (shared checks) · ADR-045 §2
History:  MEH-4432 (creation)
"""

from typing import cast
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_producer, require_verified_producer
from app.database import get_db
from app.models import User
from app.models.order_destinations import ProducerOrderDestination
from app.rate_limit import get_real_client_ip, limiter
from app.schemas.order_destinations import (
    OrderDestinationChange,
    OrderDestinationCreate,
    OrderDestinationOut,
    OrderDestinationSampleOut,
    OrderDestinationStarted,
    OrderDestinationVerifyIn,
)
from app.services.order_destination_outbox import change_step
from app.services.order_scope import change_scope
from app.services import order_destination_outbox as outbox
from app.services import order_destination_verify as verify
from app.services import order_destinations as destinations
from app.services.business_owner import lock_as_owner
from app.services.producer_queries import business_not_found, get_producer_or_404
from app.utils.clock import utc_now

router = APIRouter(prefix="/producers/me", tags=["order-destinations"])
public_router = APIRouter(tags=["order-destinations"])

ALREADY_VERIFIED_DETAIL = api_error_detail(
    "order_destination_already_verified", "הכתובת הזאת כבר אושרה"
)
SAMPLE_UNAVAILABLE_DETAIL = api_error_detail(
    "order_destination_sample_unavailable",
    "אפשר לשלוח הזמנה לדוגמה רק לכתובת שאישרו ושמקבלת הזמנות.",
)
# REUSES: the newsletter's code, the same sentence.
BAD_LINK_DETAIL = api_error_detail(
    "unsubscribe_link_invalid", "הקישור אינו תקין או שפג תוקפו."
)


# Codes and emails go to an address the owner typed, so the adds and
# resends are counted per business too, not only per IP.
# REUSES: routers/product_describe.py _business_key / _mark_owner.
PER_BUSINESS_DAILY = "10/day"


def _destinations_key(request: Request) -> str:
    key = getattr(request.state, "destinations_key", None)
    return key or get_real_client_ip(request)


SAMPLES_PER_BUSINESS_DAILY = "10/day"


def _sample_key(request: Request) -> str:
    return f"destination-sample:{request.path_params.get('destination_id')}"


def _verified_owner(
    request: Request, user: User = Depends(require_verified_producer)
) -> User:
    request.state.destinations_key = f"destinations:{user.producer_id or user.id}"
    return user


def _started_out(
    dest: ProducerOrderDestination, started: verify.Started
) -> OrderDestinationStarted:
    return OrderDestinationStarted(
        destination=OrderDestinationOut.model_validate(dest),
        verify_code=started.code,
        verify_link=started.link,
        email_sent=started.email_sent,
    )


@router.get("/order-destinations", response_model=list[OrderDestinationOut])
@limiter.limit("120/minute")
def list_my_order_destinations(
    request: Request,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[ProducerOrderDestination]:
    return destinations.list_live(
        db, cast(UUID, get_producer_or_404(db, user.producer_id).id)
    )


@router.post(
    "/order-destinations", response_model=OrderDestinationStarted, status_code=201
)
# A confirmation email goes to an address the owner typed: few adds a day.
@limiter.limit("20/day")
@limiter.shared_limit(
    PER_BUSINESS_DAILY, scope="order-destinations-send", key_func=_destinations_key
)
def add_my_order_destination(
    request: Request,
    data: OrderDestinationCreate,
    user: User = Depends(_verified_owner),
    db: Session = Depends(get_db),
) -> OrderDestinationStarted:
    producer = get_producer_or_404(db, user.producer_id)
    lock_as_owner(db, user, business_not_found().detail)
    dest = destinations.create(db, producer, data, verified_at=None)
    return _started_out(dest, verify.start(db, producer, dest, utc_now()))


@router.post(
    "/order-destinations/{destination_id}/send-code",
    response_model=OrderDestinationStarted,
)
@limiter.limit("10/hour")
@limiter.shared_limit(
    PER_BUSINESS_DAILY, scope="order-destinations-send", key_func=_destinations_key
)
def resend_my_order_destination_code(
    request: Request,
    destination_id: UUID,
    user: User = Depends(_verified_owner),
    db: Session = Depends(get_db),
) -> OrderDestinationStarted:
    producer = get_producer_or_404(db, user.producer_id)
    dest = destinations.get_live(db, cast(UUID, producer.id), destination_id)
    if dest.verified_at is not None:
        raise HTTPException(status_code=409, detail=ALREADY_VERIFIED_DETAIL)
    return _started_out(dest, verify.start(db, producer, dest, utc_now()))


@router.post(
    "/order-destinations/{destination_id}/sample",
    response_model=OrderDestinationSampleOut,
)
# The holder agreed to real orders, not to tests: one sample per address per
# 10 minutes, and a business-wide daily count of its own, so samples never
# use up the adds and codes of the day.
# Shared: a plain limit counts per URL, so per address and not per business.
# First in the list, so counted last: a press another limit refused does not spend it.
@limiter.shared_limit(
    SAMPLES_PER_BUSINESS_DAILY,
    scope="order-destinations-sample",
    key_func=_destinations_key,
)
@limiter.limit("1/10 minutes", key_func=_sample_key)
def send_my_order_destination_sample(
    request: Request,
    destination_id: UUID,
    user: User = Depends(_verified_owner),
    db: Session = Depends(get_db),
) -> OrderDestinationSampleOut:
    producer = get_producer_or_404(db, user.producer_id)
    dest = destinations.get_live(db, cast(UUID, producer.id), destination_id)
    if outbox.sample_unavailable(db, dest) is not None:
        raise HTTPException(status_code=409, detail=SAMPLE_UNAVAILABLE_DETAIL)
    return OrderDestinationSampleOut(
        sent=outbox.send_sample(db, producer, dest) == "sent"
    )


@router.patch(
    "/order-destinations/{destination_id}", response_model=OrderDestinationOut
)
@limiter.limit("60/hour")
def change_my_order_destination(
    request: Request,
    destination_id: UUID,
    data: OrderDestinationChange,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> ProducerOrderDestination:
    """MEH-4467: which orders the address gets from now on, and whether at once
    or as a backup. The address itself never changes here, so its confirmation
    stands."""
    producer = get_producer_or_404(db, user.producer_id)
    producer_id = cast(UUID, producer.id)
    dest = destinations.get_live(db, producer_id, destination_id)
    if dest.pause_reason == "opted_out":
        raise HTTPException(status_code=409, detail=destinations.OPTED_OUT_DETAIL)
    change_scope(db, producer_id, dest, data)
    if data.step is not None:
        change_step(db, dest, data.step, utc_now())
    db.commit()
    db.refresh(dest)
    return dest


@router.delete("/order-destinations/{destination_id}", status_code=204)
@limiter.limit("60/hour")
def remove_my_order_destination(
    request: Request,
    destination_id: UUID,
    user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Response:
    producer = get_producer_or_404(db, user.producer_id)
    dest = destinations.get_live(db, cast(UUID, producer.id), destination_id)
    destinations.remove_destination(db, dest, utc_now())
    return Response(status_code=204)


@public_router.post(verify.VERIFY_PATH, status_code=200)
@limiter.limit("20/hour")
def confirm_order_destination(
    request: Request, data: OrderDestinationVerifyIn, db: Session = Depends(get_db)
) -> dict[str, str]:
    """The email page's «מאשרים» press. The token is the authorization."""
    if not verify.confirm_email(db, data.token):
        raise HTTPException(status_code=400, detail=BAD_LINK_DETAIL)
    return {"detail": "האישור התקבל. מעכשיו הזמנות יגיעו גם לכתובת הזאת."}
