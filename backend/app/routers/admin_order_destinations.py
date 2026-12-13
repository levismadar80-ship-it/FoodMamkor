"""
Module:   admin_order_destinations
Purpose:  Admin list / add / remove / resume of a business's order
          destinations (ADR-045 phase 1): the extra places a new order is
          copied to besides the owner's own route, under
          /admin/producers/{producer_id}/order-destinations.
Touches:  producer_order_destinations.
Does NOT: Send anything (services/order_destination_outbox.py does). Does NOT
          run the person-side confirmation (code / email token): an admin adds
          a destination after the business asked for it in writing, and the
          add is the attestation (`verified_at` = now); the owner's own adds
          wait for the person (routers/producer_me_order_destinations.py).
          Does NOT lift an opt-out pause: that was the person's choice
          (ADR-045 §3). The checks and the insert are shared:
          services/order_destinations.py (MEH-4432).
Related:  docs/decisions/ADR-045-order-delivery-routes.md,
          routers/admin_producer_locations.py (same admin shape),
          tests/test_meh4424_order_destinations.py
History:  MEH-4424 (creation) · MEH-4432 (checks moved to the service)
"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.models import Producer, User
from app.models.order_destinations import ProducerOrderDestination
from app.rate_limit import limiter
from app.schemas.order_destinations import (
    OrderDestinationCreate,
    OrderDestinationOut,
)
from app.services import admin_audit
from app.services import order_destinations as destinations
from app.services.order_destinations import (
    BUSINESS_NOT_FOUND_DETAIL,
    OPTED_OUT_DETAIL,
)
from app.utils.clock import utc_now

router = APIRouter(prefix="/admin/producers", tags=["admin-order-destinations"])


def _producer_or_404(db: Session, producer_id: UUID) -> Producer:
    producer = db.query(Producer).filter(Producer.id == producer_id).first()
    if producer is None:
        raise HTTPException(status_code=404, detail=BUSINESS_NOT_FOUND_DETAIL)
    return producer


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
    return destinations.list_live(db, producer_id)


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
    # The admin adds it at the business's written request, and that is the
    # attestation (module docstring).
    dest = destinations.create(db, producer, data, verified_at=utc_now())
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
    dest = destinations.get_live(db, producer_id, destination_id)
    soft = destinations.remove_destination(db, dest, utc_now())
    admin_audit.note(user, after={"removed": True, "soft": soft})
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
    dest = destinations.get_live(db, producer_id, destination_id)
    if dest.pause_reason == "opted_out":
        raise HTTPException(status_code=409, detail=OPTED_OUT_DETAIL)
    dest.paused_at = None  # type: ignore[assignment]
    dest.pause_reason = None  # type: ignore[assignment]
    dest.failures = 0  # type: ignore[assignment]
    db.commit()
    admin_audit.note(user, after={"resumed": True})
    db.refresh(dest)
    return dest
