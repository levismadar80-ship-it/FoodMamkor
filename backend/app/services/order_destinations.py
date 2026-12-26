"""
Module:   order_destinations
Purpose:  The one way a business's order destination is added or removed,
          for the admin routes (verified at once, the admin attests) and the
          owner's routes (waits for the person on it to confirm, ADR-045 §2).
Touches:  producer_order_destinations.
Does NOT: send anything (order_destination_outbox.py), or run the person's
          confirmation (order_destination_verify.py). Does NOT check who is
          calling: each router does that first.
Related:  routers/admin_order_destinations.py · routers/producer_me_order_destinations.py
History:  MEH-4432 (moved out of the admin router so both callers share it).
"""

import re
from typing import cast
from datetime import datetime
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models import Producer, ProducerLocation, User
from app.models.order_destinations import (
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.schemas.order_destinations import OrderDestinationCreate
from app.services.signup_race import canonical_email
from app.utils.phone import canonical_il_msisdn

# MEH-1943 shape; the same words are error.api.<code> in he.json. Listed for
# Sapir's word-for-word check (rule 22) in the PR body.
NOT_FOUND_DETAIL = api_error_detail(
    "order_destination_not_found", "הכתובת הזאת לא נמצאה"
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
DUPLICATE_DETAIL = api_error_detail(
    "order_destination_duplicate", "הכתובת הזאת כבר נוספה"
)
# REUSES: the one «בית העסק לא נמצא» key in he.json (messages-hygiene).
BUSINESS_NOT_FOUND_DETAIL = api_error_detail("merge_page_not_found", "בית העסק לא נמצא")
POINT_NOT_FOUND_DETAIL = api_error_detail(
    "pickup_point_not_found", "נקודת האיסוף לא נמצאה"
)
OPTED_OUT_DETAIL = api_error_detail(
    "order_destination_opted_out",
    "ביקשו להפסיק לקבל הזמנות בכתובת הזאת, אז אי אפשר לחדש אותה",
)

# Deliberately loose: one «@», a dot in the domain, no spaces. The send is the
# real test; a failed address pauses the destination (ADR-045 §3).
# Domain labels exclude the dot, so the dots split the domain one way only
# and a long run of «!.» cannot make the match backtrack (CodeQL py/polynomial-redos).
_EMAIL = re.compile(r"^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$")


def get_live(
    db: Session, producer_id: UUID, destination_id: UUID
) -> ProducerOrderDestination:
    """The business's destination, not removed; anything else is 404 (IDOR:
    the destination must belong to the business the caller may act for)."""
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


def list_live(db: Session, producer_id: UUID) -> list[ProducerOrderDestination]:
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


def canonical_address(channel: str, raw: str) -> str:
    if channel == "whatsapp":
        msisdn = canonical_il_msisdn(raw)
        if msisdn is None:
            raise HTTPException(status_code=422, detail=BAD_PHONE_DETAIL)
        return msisdn
    email = canonical_email(raw)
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
            found.add(canonical_email(str(owner.email)))
        mobile = canonical_il_msisdn(str(owner.phone or ""))
        if mobile:
            found.add(mobile)
    return found


def _check_point(db: Session, producer_id: UUID, point_id: UUID | None) -> None:
    if point_id is None:
        return
    # The pickup point must be this business's own (IDOR).
    owned = (
        db.query(ProducerLocation.id)
        .filter(
            ProducerLocation.id == point_id,
            ProducerLocation.producer_id == producer_id,
        )
        .first()
    )
    if owned is None:
        raise HTTPException(status_code=404, detail=POINT_NOT_FOUND_DETAIL)


def create(
    db: Session,
    producer: Producer,
    data: OrderDestinationCreate,
    verified_at: datetime | None,
) -> ProducerOrderDestination:
    """Add a destination after every check; commits. `verified_at` is now for
    an admin's add (the attestation) and None for an owner's (ADR-045 §2)."""
    producer_id = cast(UUID, producer.id)
    address = canonical_address(data.channel, data.address)
    if address in _owner_addresses(db, producer):
        raise HTTPException(status_code=409, detail=OWNER_ROUTE_DETAIL)
    _check_point(db, producer_id, data.pickup_location_id)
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
    enforce_cap(len(list_live(db, producer_id)), "order_destinations")  # MEH-3022
    dest = ProducerOrderDestination(
        producer_id=producer_id,
        channel=data.channel,
        address=address,
        label=(data.label or "").strip() or None,
        step=data.step,
        pickup_location_id=data.pickup_location_id,
        verified_at=verified_at,
    )
    db.add(dest)
    try:
        db.commit()
    except IntegrityError:  # two adds at once: the partial unique index
        db.rollback()
        raise HTTPException(status_code=409, detail=DUPLICATE_DETAIL) from None
    db.refresh(dest)
    return dest


def remove_destination(
    db: Session, dest: ProducerOrderDestination, now: datetime
) -> bool:
    """Remove; commits. Soft (True) when it already heard of an order, so the
    record of who heard survives (ADR-045 §2); the partial unique index frees
    the address for a re-add either way."""
    received = (
        db.query(ProductOrderDestinationDelivery.id)
        .filter(ProductOrderDestinationDelivery.destination_id == dest.id)
        .first()
    )
    if received is None:
        db.delete(dest)
    else:
        dest.removed_at = now  # type: ignore[assignment]
    db.commit()
    return received is not None
