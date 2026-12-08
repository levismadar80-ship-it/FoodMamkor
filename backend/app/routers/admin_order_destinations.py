"""
Module:   admin_order_destinations
Purpose:  Admin list / add / remove / resume of a business's order
          destinations (ADR-045 phase 1): the extra places a new order is
          copied to besides the owner's own route, under
          /admin/producers/{producer_id}/order-destinations.
Touches:  producer_order_destinations.
Does NOT: Send anything (services/order_destination_outbox.py does). Does NOT
          run the person-side verification flow (code / email token): that is
          phase 2 with the owner's screen. In phase 1 only an admin adds a
          destination, after the business asked for it in writing, and the
          add is the attestation (`verified_at` = now). Does NOT lift an
          opt-out pause: that was the person's choice (ADR-045 §3).
Related:  docs/decisions/ADR-045-order-delivery-routes.md,
          routers/admin_producer_locations.py (same admin shape),
          tests/test_meh4424_order_destinations.py
History:  MEH-4424 (creation)
"""

import re
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.auth import require_admin
from app.database import get_db
from app.limits import enforce_cap
from app.models import Producer, ProducerLocation, User
from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.rate_limit import limiter
from app.schemas.order_destinations import (
    OrderDestinationCreate,
    OrderDestinationOut,
)
from app.services import admin_audit
from app.utils.clock import utc_now
from app.utils.phone import canonical_il_msisdn

router = APIRouter(prefix="/admin/producers", tags=["admin-order-destinations"])

# MEH-1943 shape; the same words are error.api.<code> in he.json. Listed for
# Sapir's word-for-word check (rule 22) in the PR body.
NOT_FOUND_DETAIL = api_error_detail(
    "order_destination_not_found", "יעד ההזמנות לא נמצא"
)
BAD_PHONE_DETAIL = api_error_detail(
    "order_destination_bad_phone", "צריך מספר נייד ישראלי, למשל 050-1234567"
)
BAD_EMAIL_DETAIL = api_error_detail(
    "order_destination_bad_email", "כתובת המייל לא תקינה. למשל: name@example.com"
)
OWNER_ROUTE_DETAIL = api_error_detail(
    "order_destination_owner_route",
    "ההזמנות כבר מגיעות לכתובת הזאת, אין צורך להוסיף אותה",
)
DUPLICATE_DETAIL = api_error_detail("order_destination_duplicate", "היעד הזה כבר נוסף")
# REUSES: the one «בית העסק לא נמצא» key in he.json (messages-hygiene).
BUSINESS_NOT_FOUND_DETAIL = api_error_detail("merge_page_not_found", "בית העסק לא נמצא")
POINT_NOT_FOUND_DETAIL = api_error_detail(
    "order_destination_point_not_found", "נקודת האיסוף לא נמצאה"
)
OPTED_OUT_DETAIL = api_error_detail(
    "order_destination_opted_out",
    "ביקשו להפסיק לקבל הזמנות בכתובת הזאת, אז אי אפשר לחדש אותה",
)

# Deliberately loose: one «@», a dot in the domain, no spaces. The send is the
# real test; a failed address pauses the destination (ADR-045 §3).
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


def _producer_or_404(db: Session, producer_id: UUID) -> Producer:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise HTTPException(status_code=404, detail=BUSINESS_NOT_FOUND_DETAIL)
    return producer


def _get_destination(
    db: Session, producer_id: UUID, destination_id: UUID
) -> ProducerOrderDestination:
    # IDOR: the destination must belong to the business in the PATH and not
    # be removed; anything else is 404, as in admin_producer_locations.
    dest = (
        db.query(ProducerOrderDestination)
        .filter(
            ProducerOrderDestination.id == destination_id,
            ProducerOrderDestination.producer_id == producer_id,
            ProducerOrderDestination.removed_at.is_(None),
        )
        .first()
    )
    if dest is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND_DETAIL)
    return dest


def _canonical_address(channel: str, raw: str) -> str:
    if channel == "whatsapp":
        msisdn = canonical_il_msisdn(raw)
        if msisdn is None:
            raise HTTPException(status_code=422, detail=BAD_PHONE_DETAIL)
        return msisdn
    email = raw.strip().lower()
    if not _EMAIL.match(email):
        raise HTTPException(status_code=422, detail=BAD_EMAIL_DETAIL)
    return email


def _owner_addresses(db: Session, producer: Producer) -> set[str]:
    """Where orders already go: the business phone and every linked
    account's email and mobile. A destination equal to one of them would send
    the same order twice to the same person."""
    found: set[str] = set()
    msisdn = canonical_il_msisdn(str(producer.phone or ""))
    if msisdn:
        found.add(msisdn)
    for owner in db.query(User).filter(User.producer_id == producer.id).all():
        if owner.email:
            found.add(str(owner.email).strip().lower())
        mobile = canonical_il_msisdn(str(owner.phone or ""))
        if mobile:
            found.add(mobile)
    return found


@router.get(
    "/{producer_id}/order-destinations",
    response_model=list[OrderDestinationOut],
)
def admin_list_order_destinations(
    producer_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[ProducerOrderDestination]:
    _producer_or_404(db, producer_id)
    return (
        db.query(ProducerOrderDestination)
        .filter(
            ProducerOrderDestination.producer_id == producer_id,
            ProducerOrderDestination.removed_at.is_(None),
        )
        .order_by(
            ProducerOrderDestination.step.asc(),
            ProducerOrderDestination.created_at.asc(),
        )
        .all()
    )


@router.post(
    "/{producer_id}/order-destinations",
    response_model=OrderDestinationOut,
    status_code=201,
)
@limiter.limit("120/hour")
def admin_create_order_destination(
    request: Request,
    producer_id: UUID,
    data: OrderDestinationCreate,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerOrderDestination:
    producer = _producer_or_404(db, producer_id)
    address = _canonical_address(data.channel, data.address)
    if address in _owner_addresses(db, producer):
        raise HTTPException(status_code=409, detail=OWNER_ROUTE_DETAIL)
    if data.pickup_location_id is not None:
        # The pickup point must be this business's own (IDOR).
        owned = (
            db.query(ProducerLocation.id)
            .filter(
                ProducerLocation.id == data.pickup_location_id,
                ProducerLocation.producer_id == producer_id,
            )
            .first()
        )
        if owned is None:
            raise HTTPException(status_code=404, detail=POINT_NOT_FOUND_DETAIL)
    live = db.query(ProducerOrderDestination).filter(
        ProducerOrderDestination.producer_id == producer_id,
        ProducerOrderDestination.removed_at.is_(None),
    )
    same = db.query(ProducerOrderDestination).filter(
        ProducerOrderDestination.producer_id == producer_id,
        ProducerOrderDestination.channel == data.channel,
        ProducerOrderDestination.address == address,
    )
    if same.filter(ProducerOrderDestination.removed_at.is_(None)).first():
        raise HTTPException(status_code=409, detail=DUPLICATE_DETAIL)
    # An opt-out is the person's choice: removing and re-adding the address
    # must not undo it (ADR-045 §3).
    if same.filter(ProducerOrderDestination.pause_reason == "opted_out").first():
        raise HTTPException(status_code=409, detail=OPTED_OUT_DETAIL)
    enforce_cap(live.count(), "order_destinations")  # MEH-3022
    dest = ProducerOrderDestination(
        producer_id=producer_id,
        channel=data.channel,
        address=address,
        label=(data.label or "").strip() or None,
        step=data.step,
        pickup_location_id=data.pickup_location_id,
        # Phase 1: the admin adds it at the business's written request, and
        # that is the attestation (module docstring).
        verified_at=utc_now(),
    )
    db.add(dest)
    try:
        db.commit()
    except IntegrityError:  # two adds at once: the partial unique index
        db.rollback()
        raise HTTPException(status_code=409, detail=DUPLICATE_DETAIL) from None
    db.refresh(dest)
    # MEH-3306 keeps only bools/ints/codes; who and when are the audit row.
    admin_audit.note(
        user,
        after={"channel": data.channel, "step": data.step, "attested": True},
    )
    return dest


@router.delete("/{producer_id}/order-destinations/{destination_id}", status_code=204)
@limiter.limit("120/hour")
def admin_delete_order_destination(
    request: Request,
    producer_id: UUID,
    destination_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Response:
    dest = _get_destination(db, producer_id, destination_id)
    received = (
        db.query(ProductOrderDestinationDelivery.id)
        .filter(ProductOrderDestinationDelivery.destination_id == dest.id)
        .first()
    )
    if received is None:
        db.delete(dest)
    else:
        # Soft: the record of who heard of an order survives (ADR-045 §2),
        # and the partial unique index frees the address for a re-add.
        dest.removed_at = utc_now()  # type: ignore[assignment]
    db.commit()
    admin_audit.note(user, after={"removed": True, "soft": received is not None})
    return Response(status_code=204)


@router.post(
    "/{producer_id}/order-destinations/{destination_id}/resume",
    response_model=OrderDestinationOut,
)
@limiter.limit("120/hour")
def admin_resume_order_destination(
    request: Request,
    producer_id: UUID,
    destination_id: UUID,
    user: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> ProducerOrderDestination:
    dest = _get_destination(db, producer_id, destination_id)
    if dest.pause_reason == "opted_out":
        raise HTTPException(status_code=409, detail=OPTED_OUT_DETAIL)
    dest.paused_at = None  # type: ignore[assignment]
    dest.pause_reason = None  # type: ignore[assignment]
    dest.failures = 0  # type: ignore[assignment]
    db.commit()
    admin_audit.note(user, after={"resumed": True})
    db.refresh(dest)
    return dest
