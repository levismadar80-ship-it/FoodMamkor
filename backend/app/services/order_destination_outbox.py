"""
Module:   order_destination_outbox
Purpose:  The messages an order owes a business's extra destinations (a staff
          phone, a branch inbox, a backup): written with the move that causes
          them, sent later with retries, the second lane beside the owner's
          route in product_order_outbox (ADR-045).
Touches:  DB tables product_order_destination_deliveries (insert, outcome),
          producer_order_destinations (failures, paused_at, pause_reason).
          Sends through product_order_outbox's _wa / _mail, so through
          whatsapp.send_template_result and email.send_email_result.
Does NOT: change an order's status. Does NOT compose its own text: the
          business message is product_order_outbox._business_text, the same
          one the owner gets. Does NOT reach the owner's own route
          (`producers.phone` + the owner's email), which stays in
          product_order_notifications. Does NOT verify a destination: phase 1
          adds them through the admin route only (routers/admin_order_destinations.py).
Related:  app/models/order_destinations.py, app/services/product_order_outbox.py
          (_owe_born and the buyer-cancel branch call in here),
          app/startup.py (the order tick runs dispatch_due),
          docs/decisions/ADR-045-order-delivery-routes.md
History:  MEH-4424 (creation; ADR-045 phase 1)

What a destination gets (ADR-045 §2–§5):
- step 1: `new_order` with the owner's, at once; step 2: `new_order` at the
  owner's 4-hour reminder, and only while the order is still `pending`;
- a destination tied to a pickup point gets only that point's orders;
- `buyer_cancelled` by email only (no approved business-side WhatsApp for it),
  and only to a destination whose `new_order` went out;
- a custom request goes by email only, as on the owner's route.
At send time the destination is read again: removed, paused or unverified
ends the row `skipped`.
"""

import logging
from datetime import datetime

from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.models import Producer, User
from app.models.producer_staff import ProducerStaff
from app.models.order_destinations import (
    ORDER_DESTINATION_PAUSE_AFTER,
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.product_orders import (
    ProducerOrderSettings,
    ProductOrder,
    ProductOrderNotification,
)
from app.services import product_order_outbox as owner_lane
from app.services import whatsapp
from app.services.outbound_guard import scheduled_send_blocked
from app.services.product_order_clock import active_deadline, rest_end_if_inside
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

BATCH = 20


# --- enqueue -------------------------------------------------------------------


def _live_destinations(
    db: Session, order: ProductOrder
) -> list[ProducerOrderDestination]:
    """The destinations of the order's business that may hear about it now."""
    return (
        db.query(ProducerOrderDestination)
        .filter(
            ProducerOrderDestination.producer_id == order.producer_id,
            ProducerOrderDestination.verified_at.isnot(None),
            ProducerOrderDestination.paused_at.is_(None),
            ProducerOrderDestination.removed_at.is_(None),
            or_(
                ProducerOrderDestination.pickup_location_id.is_(None),
                ProducerOrderDestination.pickup_location_id == order.pickup_location_id,
            ),
            # A revoked staff member keeps her row (status «revoked»), so the
            # CASCADE never fires; her destination stops here (ADR-045 §2).
            or_(
                ProducerOrderDestination.staff_id.is_(None),
                ProducerOrderDestination.staff_id.in_(
                    select(ProducerStaff.id).where(ProducerStaff.status == "active")
                ),
            ),
        )
        .order_by(ProducerOrderDestination.created_at)
        .all()
    )


def _owe(
    db: Session,
    order: ProductOrder,
    destination: ProducerOrderDestination,
    kind: str,
    when: datetime,
) -> None:
    db.execute(
        pg_insert(ProductOrderDestinationDelivery)
        .values(
            order_id=order.id, destination_id=destination.id, kind=kind, send_after=when
        )
        .on_conflict_do_nothing(index_elements=["order_id", "kind", "destination_id"])
    )


def owe_born(db: Session, order: ProductOrder, now: datetime) -> None:
    """A new order: step 1 hears now, step 2 at the owner's reminder."""
    # MEH-4146: the same refusal as the owner lane, for the same reason.
    if scheduled_send_blocked():
        return
    reminder_at = active_deadline(now, owner_lane.REMIND_BUSINESS_AFTER_HOURS)
    for destination in _live_destinations(db, order):
        if order.is_custom and destination.channel != "email":
            continue  # MEH-4390: a custom request has no WhatsApp template
        when = now if int(destination.step) == 1 else reminder_at
        _owe(db, order, destination, "new_order", when)


def owe_buyer_cancelled(db: Session, order: ProductOrder, now: datetime) -> None:
    """The buyer cancelled: every email destination that was told of the
    order hears it was cancelled. A WhatsApp destination cannot yet: there is
    no approved business-side template for it (ADR-045 §5)."""
    if scheduled_send_blocked():
        return
    told = (
        db.query(ProducerOrderDestination)
        .join(
            ProductOrderDestinationDelivery,
            ProductOrderDestinationDelivery.destination_id
            == ProducerOrderDestination.id,
        )
        .filter(
            ProductOrderDestinationDelivery.order_id == order.id,
            ProductOrderDestinationDelivery.kind == "new_order",
            ProductOrderDestinationDelivery.outcome == "sent",
            ProducerOrderDestination.channel == "email",
            ProducerOrderDestination.removed_at.is_(None),
        )
        .all()
    )
    for destination in told:
        _owe(db, order, destination, "buyer_cancelled", now)


# --- sending -------------------------------------------------------------------


def _skip_code(
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
    order: ProductOrder,
) -> str | None:
    """Why this row is no longer owed, or None when it still is."""
    if destination.removed_at is not None:
        return "removed"
    if destination.paused_at is not None:
        return "paused"
    if destination.verified_at is None:
        return "unverified"
    status = str(order.status)
    if row.kind == "new_order" and int(destination.step) == 2 and status != "pending":
        return "not_relevant"  # answered before the backup was needed
    if row.kind == "new_order" and status in ("cancelled", "declined", "expired"):
        return "not_relevant"  # MEH-3768, as on the owner's route
    return None


def _compose(
    db: Session,
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
    order: ProductOrder,
    now: datetime,
) -> owner_lane._Message | str:
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    owner = (
        db.query(User)
        .filter(User.producer_id == producer.id)
        .order_by(User.created_at, User.id)
        .first()
    )
    test = bool(producer.is_test or (owner is not None and owner.is_test))
    template, subject, body = owner_lane._business_text(str(row.kind), order, now)
    if destination.channel == "email":
        if row.kind == "new_order":
            body += owner_lane.sold_out_line(db, order)
        subject = owner_lane.BUSINESS_SUBJECT.format(
            business_name=producer.name, subject=subject
        )
        mail = owner_lane._mail(
            str(destination.address), subject, body, test, f"order_{row.kind}"
        )
        return owner_lane._Message(mail)
    if row.kind != "new_order":
        return "no_template"
    if str(order.status) != "pending":
        return "auto_confirmed"  # the template asks for approval
    return owner_lane._Message(
        owner_lane._wa(f"+{destination.address}", template, test)
    )


def _owner_route_failed(db: Session, row: ProductOrderDestinationDelivery) -> bool:
    """A failure the owner's route had too (a paused template, an outage) is
    not this destination's fault, so it does not count toward a pause."""
    return (
        db.query(ProductOrderNotification.id)
        .filter(
            ProductOrderNotification.order_id == row.order_id,
            ProductOrderNotification.kind == row.kind,
            ProductOrderNotification.outcome == "failed",
        )
        .first()
        is not None
    )


def _count(
    db: Session,
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
    outcome: str,
    now: datetime,
) -> None:
    """Keep the destination's failure counter, and pause it (ADR-045 §3)."""
    if outcome == "sent":
        db.execute(
            update(ProducerOrderDestination)
            .where(ProducerOrderDestination.id == destination.id)
            .values(failures=0)
        )
        return
    if outcome == whatsapp.OUTCOME_OPTED_OUT:
        _pause(db, destination, "opted_out", now)
        return
    if str(row.outcome) != "failed" or _owner_route_failed(db, row):
        return
    # Atomic: two workers can finish this destination's rows at once.
    failures = db.execute(
        update(ProducerOrderDestination)
        .where(ProducerOrderDestination.id == destination.id)
        .values(failures=ProducerOrderDestination.failures + 1)
        .returning(ProducerOrderDestination.failures)
    ).scalar_one()
    if failures >= ORDER_DESTINATION_PAUSE_AFTER:
        _pause(db, destination, "failures", now)


def _pause(
    db: Session, destination: ProducerOrderDestination, reason: str, now: datetime
) -> None:
    db.execute(
        update(ProducerOrderDestination)
        .where(
            ProducerOrderDestination.id == destination.id,
            ProducerOrderDestination.paused_at.is_(None),
        )
        .values(paused_at=now, pause_reason=reason)
    )
    log.info(
        "[ORDER-DESTINATIONS] paused destination_id=%s reason=%s",
        destination.id,
        reason,
    )


def _handle(db: Session, row: ProductOrderDestinationDelivery, now: datetime) -> None:
    order = db.query(ProductOrder).filter(ProductOrder.id == row.order_id).one()
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    destination = (
        db.query(ProducerOrderDestination)
        .filter(ProducerOrderDestination.id == row.destination_id)
        .one()
    )
    if row.send_after < now - owner_lane.STALE_AFTER:
        owner_lane._finish(row, "stale", now)  # type: ignore[arg-type]
        return
    skip = _skip_code(row, destination, order)
    if skip is not None:
        owner_lane._finish(row, skip, now)  # type: ignore[arg-type]
        return
    observant = (
        db.query(ProducerOrderSettings.shabbat_observant)
        .filter(ProducerOrderSettings.producer_id == producer.id)
        .scalar()
    )
    rest_end = rest_end_if_inside(now) if observant else None
    if rest_end is not None:
        row.send_after = rest_end  # type: ignore[assignment]
        return
    message = _compose(db, row, destination, order, now)
    outcome = message if isinstance(message, str) else message.send()
    owner_lane._finish(row, outcome, now)  # type: ignore[arg-type]
    _count(db, row, destination, outcome, now)


def dispatch_due(db: Session, now: datetime | None = None, limit: int = BATCH) -> int:
    """Send up to `limit` due deliveries, one short transaction each; the same
    lock-send-commit loop as product_order_outbox.dispatch_due (at least
    once). Returns how many rows were handled."""
    now = now or utc_now()
    handled = 0
    while handled < limit:
        row = (
            db.query(ProductOrderDestinationDelivery)
            .filter(
                ProductOrderDestinationDelivery.outcome == "pending",
                ProductOrderDestinationDelivery.send_after <= now,
            )
            .order_by(ProductOrderDestinationDelivery.send_after)
            .with_for_update(skip_locked=True)
            .first()
        )
        if row is None:
            break
        try:
            _handle(db, row, now)
            db.commit()
        except Exception:  # noqa: BLE001 — one bad row must not stop the batch
            db.rollback()
            log.exception(
                "order destinations: delivery failed (delivery_id=%s)", row.id
            )
            failed = (
                db.query(ProductOrderDestinationDelivery)
                .filter_by(id=row.id, outcome="pending")
                .with_for_update()
                .first()
            )
            if failed is not None:
                failed.outcome, failed.last_error = "failed", "error"  # type: ignore[assignment]
            db.commit()
        handled += 1
    return handled
