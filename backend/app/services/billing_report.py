# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_report
Purpose:  A business reads its monthly summaries and reports a booking that did
          not take place; the admin answers, or lowers a charge (terms §11
          «dispute»).
Touches:  billing_adjustments, billing_statements, billable_events (void, via
          billing_ledger); reads the bookings' items for their names. Queues
          the answer to the owner and a line in the admin's morning email.
Does NOT: raise a charge, take payment, or return personal data. A booking is
          named by its item and date, never by who booked.
Related:  app/services/billing_month.py (writes, sends and closes the summary) ·
          app/routers/billing_statements.py.
History:  MEH-3180 (stage 4, 2026-12-24).
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models.billing import BillableEvent
from app.models.billing_accounts import BillingAdjustment, BillingStatement
from app.models.events import (
    Event,
    Experience,
    GroupBuy,
    GroupBuyCommit,
    Registration,
)
from app.models.models import Producer
from app.models.product_orders import ProductOrder
from app.models.utc_datetime import as_utc
from app.services import admin_digest, billing_ledger, billing_month, billing_statement
from app.services.auth_notifications import (
    _sanitize_wa_param,  # noqa: PLC2701 — an owner-typed name kept to one line
)
from app.services.billing_notice import (
    _notice_day,  # noqa: PLC2701 — one way to write a date in the billing emails
    _price_text,  # noqa: PLC2701 — one way to write an amount in these emails
)
from app.services.email_outbox import enqueue_email
from app.services.product_order_handover import agreed_end
from app.services.weekly_owner_summary import (
    _owner,  # noqa: PLC2701 — the verified, unblocked owner, one definition
)
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now

KIND_ANSWER = "billing_report_answer"
# Stands in for the free text of a deleted business; the column needs a value.
WORDS_DELETED = "נמחק עם בית העסק"


def forget_words(db: Session, producer_id: UUID) -> None:
    """The billing records outlive a deleted business, without what people
    wrote in them: a reason may name a customer. Amounts and dates stay."""
    rows = db.query(BillingAdjustment).filter(
        BillingAdjustment.producer_id == producer_id
    )
    rows.filter(BillingAdjustment.answer.isnot(None)).update(
        {"answer": WORDS_DELETED}, synchronize_session=False
    )
    rows.update({"reason": WORDS_DELETED}, synchronize_session=False)


class ReportRefused(Exception):
    """The summary is not open for this; `code` says why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


# ---------- reading ----------


def _open_reports(db: Session, statement_ids: list[Any]) -> dict[Any, int]:
    rows = (
        db.query(BillingAdjustment.statement_id, func.count(BillingAdjustment.id))
        .filter(
            BillingAdjustment.statement_id.in_(statement_ids),
            BillingAdjustment.status == "open",
        )
        .group_by(BillingAdjustment.statement_id)
    )
    return {statement_id: int(count) for statement_id, count in rows}


def _commission_owed(statement: Any) -> bool:
    """False too once a correction took the month under the threshold."""
    return bool(statement.commission_agorot + statement.adjustment_agorot > 0)


def can_report(statement: Any) -> bool:
    return bool(
        statement.status == "sent"
        and _commission_owed(statement)
        and israel_today() <= statement.dispute_until
    )


def _statement_out(statement: Any, open_reports: int) -> dict[str, Any]:
    return {
        "id": statement.id,
        "month": billing_month.month_of(statement).label(),
        "status": statement.status,
        "bookings": statement.bookings,
        "value_agorot": statement.value_agorot,
        "threshold_agorot": statement.threshold_agorot,
        "commission_agorot": statement.commission_agorot,
        "subscription_fee_agorot": statement.subscription_fee_agorot,
        "adjustment_agorot": statement.adjustment_agorot,
        "total_agorot": statement.total_agorot,
        "report_until": statement.dispute_until,
        "can_report": can_report(statement),
        "open_reports": open_reports,
    }


def list_statements(db: Session, producer_id: Any) -> list[dict[str, Any]]:
    """The business's summaries, newest first. A draft was not told yet."""
    rows: Any = (
        db.query(BillingStatement)
        .filter(
            BillingStatement.producer_id == producer_id,
            BillingStatement.status != "draft",
        )
        .order_by(BillingStatement.month.desc())
        .all()
    )
    waiting = _open_reports(db, [r.id for r in rows])
    return [_statement_out(r, waiting.get(r.id, 0)) for r in rows]


def _item_names(db: Session, events: list[Any]) -> dict[Any, str]:
    """Ledger row id → the workshop, event, group or order it was for. A sign-up is
    deleted 30 days after its date, so some rows have no name."""
    sources = [e.source_id for e in events]
    names: dict[Any, str] = {}
    for column, model in (
        (Registration.event_id, Event),
        (Registration.experience_id, Experience),
    ):
        found = (
            db.query(Registration.id, model.title)
            .join(model, model.id == column)
            .filter(Registration.id.in_(sources))
        )
        names.update({source: title for source, title in found})
    groups = (
        db.query(GroupBuyCommit.id, GroupBuy.title)
        .join(GroupBuy, GroupBuy.id == GroupBuyCommit.group_buy_id)
        .filter(GroupBuyCommit.id.in_(sources))
    )
    names.update({source: title for source, title in groups})
    # An order has no title: its day tells the business which one it was, also
    # when it was counted two days after its reminder.
    orders = db.query(ProductOrder).filter(ProductOrder.id.in_(sources))
    names.update(
        {
            o.id: "הזמנת מוצרים ל-"
            + _notice_day(as_utc(agreed_end(o)).astimezone(ISRAEL_TZ).date())
            for o in orders
        }
    )
    return {e.id: names[e.source_id] for e in events if e.source_id in names}


def own_statement(
    db: Session, producer_id: Any, statement_id: UUID, *, lock: bool = False
) -> Any:
    """One of the caller's own summaries, or None. Another business's id and a
    draft answer the same as an id that does not exist."""
    query = db.query(BillingStatement).filter(
        BillingStatement.id == statement_id,
        BillingStatement.producer_id == producer_id,
        BillingStatement.status != "draft",
    )
    if lock:
        query = query.with_for_update().populate_existing()
    return query.first()


def statement_detail(db: Session, statement: Any) -> dict[str, Any]:
    """The summary with the bookings it counted, oldest first."""
    month = billing_month.month_of(statement)
    producer = db.get(Producer, statement.producer_id)
    account = billing_month.account_for(db, producer, month)
    written = statement.sent_at or statement.created_at
    # A booking cancelled before the summary was written is not in it.
    events = [
        e
        for e in billing_month.events_of(db, statement.producer_id, month).order_by(
            BillableEvent.occurred_at, BillableEvent.id
        )
        if e.status == "counted" or as_utc(e.voided_at) >= as_utc(written)
    ]
    reports = {
        r.billable_event_id: r
        for r in db.query(BillingAdjustment).filter(
            BillingAdjustment.statement_id == statement.id,
            BillingAdjustment.kind == "dispute",
        )
    }
    names = _item_names(db, events)
    charged = _commission_owed(statement)
    rows = []
    for event in events:
        report: Any = reports.get(event.id)
        booking = billing_month.booking_of(event)
        rows.append(
            {
                "id": event.id,
                "kind": event.kind,
                "name": names.get(event.id),
                "counted_at": as_utc(event.occurred_at),
                "quantity": event.quantity,
                "value_agorot": event.base_amount_agorot,
                "commission_agorot": (
                    billing_statement.booking_commission(account, booking)
                    if charged
                    else 0
                ),
                "cancelled": event.status == "voided",
                "report": report
                and {
                    "status": report.status,
                    "reason": report.reason,
                    "answer": report.answer,
                },
            }
        )
    waiting = _open_reports(db, [statement.id]).get(statement.id, 0)
    return {**_statement_out(statement, waiting), "rows": rows}


# ---------- the business reports ----------


def report_booking(
    db: Session, producer: Any, statement: Any, event_id: UUID, reason: str
) -> None:
    """Keep one booking out of the charge until it is answered. `statement` is
    locked by the caller, so it cannot close in the middle."""
    if not can_report(statement):
        raise ReportRefused("billing_report_closed")
    event: Any = (
        billing_month.events_of(db, producer.id, billing_month.month_of(statement))
        .filter(BillableEvent.id == event_id, BillableEvent.status == "counted")
        .first()
    )
    if event is None:
        raise ReportRefused("billing_report_no_booking")
    known = db.query(BillingAdjustment.id).filter(
        BillingAdjustment.billable_event_id == event_id,
        BillingAdjustment.kind == "dispute",
    )
    if known.first() is not None:
        raise ReportRefused("billing_report_already_sent")
    db.add(
        BillingAdjustment(
            producer_id=producer.id,
            statement_id=statement.id,
            kind="dispute",
            billable_event_id=event_id,
            reason=reason,
        )
    )
    admin_digest.defer_in(
        db,
        admin_digest.APPROVE,
        f"{_sanitize_wa_param(str(producer.name))}: דיווח על הזמנה שלא התקיימה, "
        f"מהסיכום של {billing_month.month_words(billing_month.month_of(statement))}. "
        f"לתשובה: {settings.frontend_url.rstrip('/')}/admin/billing",
    )
    db.commit()


# ---------- the admin answers ----------


def list_open_reports(db: Session) -> list[dict[str, Any]]:
    """Reports that wait for an answer, oldest first."""
    found: Any = (
        db.query(BillingAdjustment, BillingStatement, BillableEvent, Producer)
        .join(BillingStatement, BillingStatement.id == BillingAdjustment.statement_id)
        .join(BillableEvent, BillableEvent.id == BillingAdjustment.billable_event_id)
        .join(Producer, Producer.id == BillingAdjustment.producer_id)
        .filter(BillingAdjustment.kind == "dispute", BillingAdjustment.status == "open")
        .order_by(BillingAdjustment.created_at)
        .all()
    )
    names = _item_names(db, [event for _, _, event, _ in found])
    return [
        {
            "id": report.id,
            "business": producer.name,
            "month": billing_month.month_of(statement).label(),
            "kind": event.kind,
            "name": names.get(event.id),
            "counted_at": as_utc(event.occurred_at),
            "value_agorot": event.base_amount_agorot,
            "reason": report.reason,
            "reported_on": as_utc(report.created_at).astimezone(ISRAEL_TZ).date(),
        }
        for report, statement, event, producer in found
    ]


def admin_statements(db: Session, month: Any) -> list[dict[str, Any]]:
    """Every business's summary of one month, drafts too."""
    found: Any = (
        db.query(BillingStatement, Producer.name)
        .join(Producer, Producer.id == BillingStatement.producer_id)
        .filter(BillingStatement.month == month.start().date())
        .order_by(BillingStatement.total_agorot.desc(), Producer.name)
        .all()
    )
    waiting = _open_reports(db, [s.id for s, _ in found])
    return [
        {**_statement_out(s, waiting.get(s.id, 0)), "business": name}
        for s, name in found
    ]


def _locked_statement(
    db: Session, statement_id: Any, statuses: tuple[str, ...] = ("sent",)
) -> Any:
    """The summary, locked, while it can still change."""
    statement: Any = (
        db.query(BillingStatement)
        .filter(BillingStatement.id == statement_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if (
        statement is None
        or statement.status not in statuses
        or statement.producer_id is None
    ):
        raise ReportRefused("billing_statement_closed")
    return statement


def build_answer_email(
    business: str, statement: Any, *, accepted: bool, answer: str
) -> tuple[str, str]:
    """(subject, body) of the answer to one report."""
    month = billing_month.month_words(billing_month.month_of(statement))
    result = (
        "בדקנו, וההזמנה ירדה מהחשבון." if accepted else "בדקנו, וההזמנה נשארת בחשבון."
    )
    body = (
        f"שלום {business},\n\n"
        f"קיבלנו את הדיווח על הזמנה שלא התקיימה, מהסיכום של {month}. {result}\n\n"
        f"התשובה שלנו: {answer}\n\n"
        f"סך הכול לתשלום על {month}: {_price_text(statement.total_agorot)}\n\n"
        f"לפירוט המלא: {settings.frontend_url}/he/producer/dashboard/billing\n\n"
        "צוות מהמקור"
    )
    return f"מהמקור: תשובה על הדיווח שלכם, {month}", body


def answer_report(db: Session, report_id: UUID, *, accept: bool, answer: str) -> None:
    """Accept (the booking leaves the charge) or reject, and tell the owner."""
    report: Any = db.get(BillingAdjustment, report_id)
    if report is None or report.kind != "dispute":
        raise ReportRefused("billing_report_not_found")
    statement = _locked_statement(db, report.statement_id)
    db.refresh(report)
    if report.status != "open":
        raise ReportRefused("billing_report_already_answered")
    producer: Any = db.get(Producer, statement.producer_id)
    if accept:
        month = billing_month.month_of(statement)
        before = billing_month.compute(db, producer, month).commission_agorot
        event: Any = db.get(BillableEvent, report.billable_event_id)
        billing_ledger.void_reported(db, event)
        after = billing_month.compute(db, producer, month).commission_agorot
        report.amount_agorot = max(min(after - before, 0), -statement.total_agorot)
        statement.adjustment_agorot += report.amount_agorot
        billing_month.refresh_total(statement)
    report.status = "accepted" if accept else "rejected"
    report.answer = answer
    report.answered_at = utc_now()
    owner = _owner(db, producer.id)
    if owner is not None:
        subject, body = build_answer_email(
            str(producer.name), statement, accepted=accept, answer=answer
        )
        test = bool(owner.is_test or producer.is_test)
        enqueue_email(db, KIND_ANSWER, str(owner.email), subject, body, test_cause=test)
    db.commit()


def lower_statement(
    db: Session, statement_id: UUID, *, amount: int, reason: str, seen_total: int
) -> None:
    """Take `amount` agorot off, with a written reason. A second press carries
    the old total and is refused. `due` too: a business may have written to us
    in time, outside the dashboard, and nothing was charged yet."""
    statement = _locked_statement(db, statement_id, ("sent", "due"))
    if statement.total_agorot != seen_total:
        raise ReportRefused("billing_statement_changed")
    if amount > statement.total_agorot:
        raise ReportRefused("billing_lower_too_much")
    db.add(
        BillingAdjustment(
            producer_id=statement.producer_id,
            statement_id=statement.id,
            kind="manual",
            status="accepted",
            amount_agorot=-amount,
            reason=reason,
            answered_at=utc_now(),
        )
    )
    statement.adjustment_agorot -= amount
    billing_month.refresh_total(statement)
    if statement.status == "due" and statement.total_agorot == 0:
        statement.status = "nothing_due"
    db.commit()
