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
          product_order_notifications. Does NOT verify a destination
          (order_destination_verify.py).
Related:  app/models/order_destinations.py, app/services/product_order_outbox.py
          (_owe_born and _owe_for_move call in here),
          app/startup.py (the order tick runs dispatch_copies_due),
          docs/decisions/ADR-045-order-delivery-routes.md
History:  MEH-4424 (creation; ADR-045 phase 1) · MEH-4429 (an email copy
          carries an unsubscribe link and List-Unsubscribe headers; the link
          pauses the destination as `opted_out`, like a WhatsApp opt-out) ·
          MEH-4467 (an accepted change, an expired order, and a buyer who asks
          to move a confirmed order)

What a destination gets (ADR-045 §2–§5):
- step 1: `new_order` with the owner's, at once; step 2: `new_order` at the
  owner's 4-hour reminder, and only while the order is still `pending`;
- a destination tied to a pickup point gets only that point's orders;
- what became of the order (`buyer_cancelled`, `change_accepted`, `expired`,
  `change_unanswered`, `change_asked`) by email only (no approved business-side
  WhatsApp for it), and only to a destination whose `new_order` went out;
- a custom request goes by email only, as on the owner's route.
At send time the destination is read again: removed, paused or unverified
ends the row `skipped`.
"""

import logging
from datetime import datetime
from types import ModuleType
from typing import Any
from uuid import UUID, uuid4

from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from app.models.models import Producer
from app.models.producer_staff import ProducerStaff
from app.models.order_destinations import (
    ORDER_DESTINATION_PAUSE_AFTER,
    ProducerOrderDestination,
    ProductOrderDestinationDelivery,
)
from app.models.product_orders import (
    PRODUCT_ORDER_CALLED_OFF_STATUSES,
    ProductOrder,
    ProductOrderEvent,
    ProductOrderNotification,
)
from app.services.business_owner import owner_account
from app.services import product_order_copy as hebrew
from app.services import product_order_business_text as business_text
from app.services import product_order_facts as facts
from app.services import product_order_moved as moved  # MEH-4467
from app.services import product_order_outbox as owner_lane
from app.services.email_quota_wait import hold_order_email
from app.services import email as email_service, email_link_token, whatsapp
from app.services import whatsapp_templates as wt
from app.services.order_scope import scope_of
from app.services.outbound_guard import scheduled_send_blocked
from app.services.owner_notices import order_copies_stopped, owe_owner
from app.services.product_order_clock import active_deadline
from app.services.product_order_copy import BUSINESS_SUBJECT
from app.services.product_order_customers import orders_so_far  # MEH-3962
from app.services.product_order_whatsapp_buttons import with_buttons
from app.utils.clock import utc_now

log = logging.getLogger(__name__)

BATCH = 20

# The row that tells a destination of the order itself, not of what became of it.
_FIRST_NEWS = ProductOrderDestinationDelivery.kind == "new_order"


# --- enqueue -------------------------------------------------------------------


def _live_destinations(
    db: Session, order: ProductOrder
) -> list[ProducerOrderDestination]:
    """The destinations of the order's business that may hear about it now."""
    live = (
        db.query(ProducerOrderDestination)
        .filter(
            ProducerOrderDestination.producer_id == order.producer_id,
            ProducerOrderDestination.verified_at.isnot(None),
            ProducerOrderDestination.paused_at.is_(None),
            ProducerOrderDestination.removed_at.is_(None),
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
    return [dest for dest in live if scope_of(dest).covers_order(order)]


def _owe_copy(  # noqa: PLR0913 — again: a copy that may already have gone out
    db: Session,
    order: ProductOrder,
    destination: ProducerOrderDestination,
    kind: str,
    when: datetime,
    again: bool = False,
) -> None:
    """again: as product_order_outbox._owe, for news that can happen twice."""
    key = ["order_id", "kind", "destination_id"]
    fresh: dict[str, Any] = {"outcome": "pending", "send_after": when, "attempts": 0}
    fresh |= {"last_error": None, "sent_at": None}
    row = pg_insert(ProductOrderDestinationDelivery).values(
        order_id=order.id, destination_id=destination.id, kind=kind, **fresh
    )
    closed = ProductOrderDestinationDelivery.outcome != "pending"
    db.execute(
        row.on_conflict_do_update(
            index_elements=key, set_=fresh | {"id": uuid4()}, where=closed
        )
        if again
        else row.on_conflict_do_nothing(index_elements=key)
    )


def owe_born(db: Session, order: ProductOrder, now: datetime) -> None:
    """A new order: step 1 hears now, step 2 at the owner's reminder."""
    # MEH-4146: the same refusal as the owner lane, for the same reason.
    if scheduled_send_blocked():
        return
    reminder_at = active_deadline(now, business_text.REMIND_BUSINESS_AFTER_HOURS)
    for destination in _live_destinations(db, order):
        if order.is_custom and destination.channel != "email":
            continue  # MEH-4390: a custom request has no WhatsApp template
        when = now if int(destination.step) == 1 else reminder_at
        _owe_copy(db, order, destination, "new_order", when)


def owe_news(
    db: Session, order: ProductOrder, kind: str, now: datetime, again: bool = False
) -> None:
    """The buyer cancelled or accepted a change, asked to move the order, or it
    expired: every email destination told of the order hears what became of it. A
    WhatsApp destination cannot yet: there is no approved business-side
    template for it (ADR-045 §5)."""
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
            _FIRST_NEWS,
            ProductOrderDestinationDelivery.outcome == "sent",
            ProducerOrderDestination.channel == "email",
            ProducerOrderDestination.removed_at.is_(None),
        )
        .all()
    )
    for destination in told:
        _owe_copy(db, order, destination, kind, now, again)


def change_step(
    db: Session, destination: ProducerOrderDestination, step: int, now: datetime
) -> None:
    """The owner turns a copy into a backup, or a backup into a copy. An unsent
    row follows her new choice. To a backup, `_skip_code` reads the step. To a
    copy, the rows still waiting for her reminder change here: a pending order
    goes now, an answered one is over, or it would arrive hours late as new.
    The caller commits."""
    if step == 1 and int(destination.step) == 2:
        waiting = (
            db.query(ProductOrderDestinationDelivery, ProductOrder.status)
            .join(
                ProductOrder,
                ProductOrder.id == ProductOrderDestinationDelivery.order_id,
            )
            .filter(
                ProductOrderDestinationDelivery.destination_id == destination.id,
                _FIRST_NEWS,
                ProductOrderDestinationDelivery.outcome == "pending",
                ProductOrderDestinationDelivery.send_after > now,
            )
        )
        for row, status in waiting:
            if status == "pending":
                row.send_after = now
            else:
                row.outcome, row.last_error = "skipped", "not_relevant"
    destination.step = step  # type: ignore[assignment]


# --- sending -------------------------------------------------------------------


def _skip_code(
    db: Session,
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
    order: ProductOrder,
) -> str | None:
    """Why this row is no longer owed, or None when it still is."""
    if destination.removed_at is not None or not _staff_still_active(db, destination):
        return "removed"
    if destination.paused_at is not None:
        return "paused"
    if destination.verified_at is None:
        return "unverified"
    # The owner may narrow the address between owing and sending. News of an
    # order it was already sent still goes: a courier must hear of the cancel.
    status = str(order.status)
    if row.kind == "new_order" and (
        not scope_of(destination).covers_order(order)
        # answered before the backup was needed
        or (int(destination.step) == 2 and status != "pending")
    ):
        return "not_relevant"
    over = {  # MEH-3768, MEH-4467: as on the owner's route
        "new_order": PRODUCT_ORDER_CALLED_OFF_STATUSES,
        "change_accepted": ("cancelled", "no_show"),
    }
    answered = row.kind == "change_asked" and order.change_asked_at is None
    if answered or status in over.get(str(row.kind), ()):
        return "not_relevant"
    held = moved.held_back(str(row.kind))  # MEH-4467
    return owner_lane.SWITCHED_OFF if held else None


def _staff_still_active(db: Session, destination: ProducerOrderDestination) -> bool:
    """A staff member revoked after the row was owed (a step-2 row waits four
    active hours) hears nothing more: the enqueue filter alone is not enough."""
    if destination.staff_id is None:
        return True
    status = (
        db.query(ProducerStaff.status)
        .filter(ProducerStaff.id == destination.staff_id)
        .scalar()
    )
    return bool(status == "active")


# On since Meta approved product_order_auto_v1 (UTILITY, seen in WhatsApp Manager
# 25/12/2026). Set it to False if Meta pauses the template: the email still goes.
AUTO_APPROVED_LIVE = True


def auto_approved_template(
    db: Session, order: ProductOrder, template: wt.WhatsAppTemplate
) -> wt.WhatsAppTemplate | None:
    """The WhatsApp for an order the site approved in the business's name, or
    None: the switch is off, or the business itself answered. Both lanes use
    it; it lives here because product_order_outbox is over the size it may grow."""
    if not AUTO_APPROVED_LIVE or type(template) is not wt.ProductOrderNewV1:
        return None
    by_site = db.query(ProductOrderEvent.id).filter_by(
        order_id=order.id, to_status="confirmed", actor="system"
    )
    if by_site.first() is None:
        return None
    return wt.ProductOrderAutoV1(**template.model_dump())


# The text with hours → the text for a nationwide parcel, which has none.
_PARCEL_TEMPLATES: dict[type[wt.WhatsAppTemplate], type[wt.WhatsAppTemplate]] = {
    wt.ProductOrderNewV1: wt.ProductOrderNewParcelV1,
    wt.ProductOrderAutoV1: wt.ProductOrderAutoParcelV1,
    wt.ProductOrderConfirmedV1: wt.ProductOrderConfirmedParcelV1,
}


def by_fulfilment(
    order: ProductOrder, template: wt.WhatsAppTemplate, words: ModuleType = hebrew
) -> tuple[wt.WhatsAppTemplate, tuple[wt.WhatsAppTemplate, ...]]:
    """The template to send first, and the ones to fall back on. A parcel's
    slot is stored as 08:00–20:00, which is no hour to tell anyone; the text
    with hours goes out only while Meta refuses the parcel's own. Both lanes
    use it; it lives here because product_order_outbox is at its size limit."""
    parcel = _PARCEL_TEMPLATES.get(type(template))
    if parcel is None or not facts._shipping(order):
        return template, ()
    values = {**template.model_dump(), "day": facts._day(order.slot_start, words)}
    fields = {key: values[key] for key in parcel.model_fields}
    return parcel(**fields), (template,)


def choices(
    db: Session, order: ProductOrder, producer: Producer, template: wt.WhatsAppTemplate
) -> tuple[wt.WhatsAppTemplate, ...]:
    """What to send the business, first choice first. Both lanes use it."""
    first, rest = by_fulfilment(order, template)
    return with_buttons(db, order, producer, (first, *rest))


def _compose_copy(
    db: Session,
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
    order: ProductOrder,
    now: datetime,
) -> owner_lane._Message | str:
    producer = db.query(Producer).filter(Producer.id == order.producer_id).one()
    _owner, _buyer, test = owner_lane.order_people(db, producer, order)
    email = destination.channel == "email"
    kind = owner_lane.KINDS.get(str(row.kind), owner_lane.Kind())
    repeat = orders_so_far(db, order) if email and kind.full_email else 0
    # MEH-4467: the worker or branch that prepares the order is told which
    # pickup place, as the owner is (MEH-4157).
    place = facts.business_pickup_place(order) if kind.names_place else None
    template, subject, body = owner_lane._business_text(
        str(row.kind), order, now, place, repeat
    )
    if email:
        body = kind.finish_email(db, order, producer, body)
        subject = BUSINESS_SUBJECT.format(business_name=producer.name, subject=subject)
        token = unsubscribe_token(destination.id)
        body += UNSUBSCRIBE_LINE.format(
            business_name=producer.name,
            url=email_link_token.token_page(UNSUBSCRIBE_PATH, token),
        )
        mail = owner_lane._mail(
            str(destination.address),
            subject,
            body,
            test,
            # MEH-3404: its own kind, so the admin cannot send it again to an
            # address the business has since removed or that unsubscribed.
            "order_copy",
            headers=email_link_token.one_click_headers(ONE_CLICK_PATH, token),
        )
        return owner_lane._Message(mail)
    if row.kind != "new_order":
        return "no_template"
    if str(order.status) != "pending":
        approved = auto_approved_template(db, order, template)
        if approved is None:
            return "auto_confirmed"  # the template asks for approval
        template = approved
    first, *rest = choices(db, order, producer, template)
    return owner_lane._Message(
        owner_lane._wa(f"+{destination.address}", first, test, tuple(rest))
    )


def _owner_route_failed(
    db: Session,
    row: ProductOrderDestinationDelivery,
    destination: ProducerOrderDestination,
) -> bool:
    """A failure the owner's route had too, on the same channel (a paused
    template, an outage), is not this destination's fault, so it does not
    count toward a pause. A step-2 copy goes out beside the owner's reminder,
    so that is the owner row it is compared with."""
    kind = str(row.kind)
    if kind == "new_order" and int(destination.step) == 2:
        kind = "business_reminder"
    return (
        db.query(ProductOrderNotification.id)
        .filter(
            ProductOrderNotification.order_id == row.order_id,
            ProductOrderNotification.kind == kind,
            ProductOrderNotification.channel == destination.channel,
            ProductOrderNotification.outcome == "failed",
        )
        .first()
        is not None
    )


def _count_copy(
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
        if _pause(db, destination, "opted_out", now):
            _tell_owner_stopped(db, destination, opted_out=True)
        return
    if str(row.outcome) != "failed" or _owner_route_failed(db, row, destination):
        return
    # Atomic: two workers can finish this destination's rows at once.
    failures = db.execute(
        update(ProducerOrderDestination)
        .where(ProducerOrderDestination.id == destination.id)
        .values(failures=ProducerOrderDestination.failures + 1)
        .returning(ProducerOrderDestination.failures)
    ).scalar_one()
    if failures >= ORDER_DESTINATION_PAUSE_AFTER and _pause(
        db, destination, "failures", now
    ):
        _tell_owner_stopped(db, destination, opted_out=False)


def _tell_owner_stopped(
    db: Session, destination: ProducerOrderDestination, opted_out: bool
) -> None:
    """MEH-4467: the owner counts on the copies, and only the settings screen
    said they had stopped."""
    producer = db.query(Producer).filter(Producer.id == destination.producer_id).one()
    owe_owner(db, producer, order_copies_stopped(destination, opted_out))


def _pause(
    db: Session, destination: ProducerOrderDestination, reason: str, now: datetime
) -> bool:
    """True when this call is the one that paused it."""
    paused = db.execute(
        update(ProducerOrderDestination)
        .where(
            ProducerOrderDestination.id == destination.id,
            ProducerOrderDestination.paused_at.is_(None),
        )
        .values(paused_at=now, pause_reason=reason)
        .returning(ProducerOrderDestination.id)
    ).scalar_one_or_none()
    log.info(
        "[ORDER-DESTINATIONS] paused destination_id=%s reason=%s",
        destination.id,
        reason,
    )
    return paused is not None


def _handle_copy(
    db: Session, row: ProductOrderDestinationDelivery, now: datetime
) -> None:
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
    skip = _skip_code(db, row, destination, order)
    if skip is not None:
        owner_lane._finish(row, skip, now)  # type: ignore[arg-type]
        return
    if owner_lane.held_for_rest(db, row, producer, now):
        return
    message = _compose_copy(db, row, destination, order, now)
    # A retry of an email that timed out but left is not a second email.
    with email_service.idempotent_send(f"destination-outbox/{row.id}"):
        outcome = message if isinstance(message, str) else message.send()
    if hold_order_email(row, outcome, now, destination.channel):
        return
    owner_lane._finish(row, outcome, now)  # type: ignore[arg-type]
    _count_copy(db, row, destination, outcome, now)


def dispatch_copies_due(
    db: Session, now: datetime | None = None, limit: int = BATCH
) -> int:
    """Send up to `limit` due deliveries, one short transaction each, through
    the owner lane's loop (at least once). Returns how many were handled."""
    return owner_lane.drain(
        db, ProductOrderDestinationDelivery, _handle_copy, now or utc_now(), limit
    )


# --- the copy email's unsubscribe link (MEH-4429) ------------------------------
# A staff inbox did not ask Mehamakor for these emails; the business added it.
# So every copy says why it came and carries a one-click way out, and the way
# out is final: nothing resumes an `opted_out` destination.

UNSUBSCRIBE_SCOPE = "order_destination_unsubscribe"
UNSUBSCRIBE_PATH = "/unsubscribe/order-copies"
ONE_CLICK_PATH = "/order-destinations/unsubscribe/one-click"
# Copy: approved by Sapir 08/12 (rule 22), listed in the PR body.
UNSUBSCRIBE_LINE = (
    "\n\nקיבלתם את ההזמנה הזאת כי בית העסק {business_name} ביקש לשלוח לכאן את ההזמנות שלו."
    "\nכדי להפסיק לקבל הזמנות בכתובת הזאת: {url}"
)


def unsubscribe_token(destination_id: object) -> str:
    return email_link_token.sign_link(UNSUBSCRIBE_SCOPE, str(destination_id))


def destination_from_token(token: str) -> UUID | None:
    """The destination a valid token names, else None. Never raises."""
    sub = email_link_token.read_link(UNSUBSCRIBE_SCOPE, token)
    if sub is None:
        return None
    try:
        return UUID(sub)
    except ValueError:
        return None


def opt_out_by_token(db: Session, token: str) -> bool:
    """Stop the destination the token names, for good. False = a bad token.
    Idempotent, and silent about a destination that is gone. An opt-out
    replaces a failure pause, so removing and re-adding cannot undo it."""
    destination_id = destination_from_token(token)
    if destination_id is None:
        return False
    stopped = db.execute(
        update(ProducerOrderDestination)
        .where(
            ProducerOrderDestination.id == destination_id,
            or_(
                ProducerOrderDestination.pause_reason.is_(None),
                ProducerOrderDestination.pause_reason != "opted_out",
            ),
        )
        .values(paused_at=utc_now(), pause_reason="opted_out")
        .returning(ProducerOrderDestination.id)
    ).scalar_one_or_none()
    destination = db.get(ProducerOrderDestination, stopped) if stopped else None
    if destination is not None and destination.removed_at is None:
        _tell_owner_stopped(db, destination, opted_out=True)
    db.commit()
    log.info("[ORDER-DESTINATIONS] opted out by link destination_id=%s", destination_id)
    return True


# ─── A sample order (MEH-4432, Sapir 08/12) ─────────────────────────────────
# The owner presses «שליחת הזמנה לדוגמה» on a confirmed destination to see
# what its people will get. WhatsApp reuses the approved new-order template
# (no new Meta template): the customer slot says it is a sample. No order row,
# no delivery row, and it never counts toward a pause.
# Copy: approved by Sapir 08/12 (rule 22), listed in the PR body.
SAMPLE_CUSTOMER = "הזמנה לדוגמה, לא אמיתית"
SAMPLE_SUBJECT = "הזמנה לדוגמה"
SAMPLE_EMAIL_BODY = (
    "זו הזמנה לדוגמה, לא הזמנה אמיתית. בית העסק {business_name} שלח אותה כדי לבדוק "
    "שההזמנות שלו מגיעות לכאן.\n\n"
    "כך תיראה הזמנה חדשה: שם הלקוח, מספר הפריטים, הסכום, איסוף או משלוח, "
    "והיום והשעות. לדוגמה: 2 פריטים, 120 ₪, איסוף עצמי מחר בין 10:00 ל-12:00."  # guard-ok: a Hebrew sample order in shekels
)


def sample_unavailable(
    db: Session, destination: ProducerOrderDestination
) -> str | None:
    """Why a sample cannot go to this destination now, else None. The same
    gates a real copy passes: confirmed, not paused, staff still active."""
    if destination.verified_at is None:
        return "not_verified"
    if destination.paused_at is not None:
        return "paused"
    if not _staff_still_active(db, destination):
        return "staff_revoked"
    return None


def send_sample(
    db: Session, producer: Producer, destination: ProducerOrderDestination
) -> str:
    """Send one sample order now; returns the outcome ("sent", "failed", a
    skip code). The caller checked sample_unavailable first."""
    owner = owner_account(db, producer.id)
    test = bool(producer.is_test or (owner is not None and owner.is_test))
    if destination.channel == "email":
        token = unsubscribe_token(destination.id)
        body = SAMPLE_EMAIL_BODY.format(business_name=producer.name)
        body += UNSUBSCRIBE_LINE.format(
            business_name=producer.name,
            url=email_link_token.token_page(UNSUBSCRIBE_PATH, token),
        )
        subject = BUSINESS_SUBJECT.format(
            business_name=producer.name, subject=SAMPLE_SUBJECT
        )
        send = owner_lane._mail(
            str(destination.address),
            subject,
            body,
            test,
            "order_sample",
            headers=email_link_token.one_click_headers(ONE_CLICK_PATH, token),
        )
    else:
        template = wt.ProductOrderNewV1(
            customer_name=SAMPLE_CUSTOMER,
            count="2",
            total="120",
            fulfilment="איסוף עצמי",
            day="מחר",
            starts="10:00",
            ends="12:00",
            link=facts.business_link(),
        )
        send = owner_lane._wa(f"+{destination.address}", template, test)
    outcome = send()
    if outcome == whatsapp.OUTCOME_OPTED_OUT:
        # The holder blocked us: the same final stop a real copy records.
        _pause(db, destination, "opted_out", utc_now())
        db.commit()
    log.info(
        "[ORDER-DESTINATIONS] sample destination_id=%s outcome=%s",
        destination.id,
        outcome,
    )
    return outcome
