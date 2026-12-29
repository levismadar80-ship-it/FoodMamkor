# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_report
Purpose:  A business reads its monthly summaries and reports a booking that did
          not take place; the admin answers, or lowers a charge (business terms §4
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
from app.models.utc_datetime import as_utc
from app.services.business_owner import verified_owner
from app.services import (
    admin_digest,
    billing_account,
    billing_ledger,
    billing_month,
    billing_payments,
    billing_statement,
)
from app.services.auth_notifications import (
    _sanitize_wa_param,  # noqa: PLC2701 — an owner-typed name kept to one line
)
from app.services.billing_notice import (
    _price_text,  # noqa: PLC2701 — one way to write an amount in these emails
)
from app.services.billing_unmarked_orders import order_names
from app.services.email_outbox import enqueue_email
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
    """False too once a correction took the month under the free amount."""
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
    names.update(order_names(db, sources))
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
    # A booking cancelled before the summary was written is not in it, and
    # neither is one of a day with no approved track.
    events = [
        e
        for e in billing_month.events_of(db, statement.producer_id, month)
        if account.counts(billing_month.booking_of(e).day())
        and (e.status == "counted" or as_utc(e.voided_at) >= as_utc(written))
    ]
    reports = {
        r.billable_event_id: r
        # Oldest first, so a second claim on one booking is the one shown.
        for r in db.query(BillingAdjustment)
        .filter(
            BillingAdjustment.statement_id == statement.id,
            BillingAdjustment.kind == "dispute",
        )
        .order_by(BillingAdjustment.created_at)
    }
    names = _item_names(db, events)
    charged = _commission_owed(statement)
    counted = [e for e in events if e.status == "counted"]
    # What each booking pays by the month's order; the same order as `counted`.
    fees = billing_statement.counted_fees(
        month, [billing_month.booking_of(e) for e in counted], account
    )
    paid = {e.id: fee for e, (_, fee) in zip(counted, fees)}
    rows = []
    for event in events:
        report: Any = reports.get(event.id)
        rows.append(
            {
                "id": event.id,
                "kind": event.kind,
                "name": names.get(event.id),
                "counted_at": as_utc(event.occurred_at),
                "quantity": event.quantity,
                "value_agorot": event.base_amount_agorot,
                # 0 = under the free amount, or taken off since.
                "commission_agorot": paid.get(event.id, 0) if charged else 0,
                "cancelled": event.status == "voided",
                "report": report
                and {
                    "status": report.status,
                    "reason": report.reason,
                    "refunded_agorot": report.refunded_agorot,
                    "answer": report.answer,
                },
            }
        )
    waiting = _open_reports(db, [statement.id]).get(statement.id, 0)
    return {**_statement_out(statement, waiting), "rows": rows}


# ---------- the business reports ----------


def report_booking(  # noqa: PLR0913 — who, which month, which booking, what
    db: Session,
    producer: Any,
    statement: Any,
    event_id: UUID,
    reason: str,
    *,
    refunded: int | None = None,
) -> None:
    """Hold the charge until one booking is answered: it did not take place,
    or, with `refunded`, that much of it went back to the customer. `statement`
    is locked by the caller, so it cannot close in the middle."""
    if not can_report(statement):
        raise ReportRefused("billing_report_closed")
    month = billing_month.month_of(statement)
    event: Any = (
        billing_month.events_of(db, producer.id, month)
        .filter(BillableEvent.id == event_id, BillableEvent.status == "counted")
        .first()
    )
    account = billing_month.account_for(db, producer, month)
    if event is None or not account.counts(billing_month.booking_of(event).day()):
        raise ReportRefused("billing_report_no_booking")
    known = db.query(BillingAdjustment).filter(
        BillingAdjustment.billable_event_id == event_id,
        BillingAdjustment.kind == "dispute",
    )
    # One that was refused leaves room for a different claim, not for the same
    # one again: «it did not happen» was refused, and now «I gave back 40 shekels».
    if any(r.status != "rejected" or r.refunded_agorot == refunded for r in known):
        raise ReportRefused("billing_report_already_sent")
    if refunded is not None and not 0 < refunded <= event.base_amount_agorot:
        raise ReportRefused("billing_report_refund_amount")
    db.add(
        BillingAdjustment(
            producer_id=producer.id,
            statement_id=statement.id,
            kind="dispute",
            billable_event_id=event_id,
            refunded_agorot=refunded,
            reason=reason,
        )
    )
    about = "הזמנה שלא התקיימה" if refunded is None else "החזר ללקוח"
    admin_digest.defer_in(
        db,
        admin_digest.APPROVE,
        f"{_sanitize_wa_param(str(producer.name))}: דיווח על {about}, "
        f"מהסיכום של {billing_month.month_words(month)}. "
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
            "refunded_agorot": report.refunded_agorot,
            "reason": report.reason,
            "reported_on": as_utc(report.created_at).astimezone(ISRAEL_TZ).date(),
        }
        for report, statement, event, producer in found
    ]


def admin_statements(db: Session, month: Any) -> list[dict[str, Any]]:
    """Every business's summary of one month, drafts too, and of a business
    whose page was deleted: it may still write to us in time."""
    found: Any = (
        db.query(BillingStatement, Producer.name)
        .outerjoin(Producer, Producer.id == BillingStatement.producer_id)
        .filter(BillingStatement.month == month.start().date())
        .order_by(BillingStatement.total_agorot.desc(), Producer.name)
        .all()
    )
    waiting = _open_reports(db, [s.id for s, _ in found])
    return [
        {
            **_statement_out(s, waiting.get(s.id, 0)),
            "business": name or billing_payments.DELETED_NAME,
        }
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
    if statement is None or statement.status not in statuses:
        raise ReportRefused("billing_statement_closed")
    return statement


def build_answer_email(business: str, statement: Any, report: Any) -> tuple[str, str]:
    """(subject, body) of the answer to one report."""
    month = billing_month.month_words(billing_month.month_of(statement))
    accepted, refund = report.status == "accepted", report.refunded_agorot is not None
    about = "על החזר ללקוח" if refund else "על הזמנה שלא התקיימה"
    result = (
        "בדקנו, והעמלה מחושבת רק על הסכום שלא הוחזר."
        if accepted and refund
        else "בדקנו, והורדנו את ההזמנה מהסכום לתשלום."
        if accepted
        else "בדקנו, וההזמנה נשארת בסכום לתשלום."
    )
    body = (
        f"שלום {business},\n\n"
        f"קיבלנו את הדיווח {about}, מהסיכום של {month}. {result}\n\n"
        f"התשובה שלנו: {report.answer}\n\n"
        f"סך הכול לתשלום על {month}: {_price_text(statement.total_agorot)}\n\n"
        f"לפירוט המלא: {settings.frontend_url}/he/producer/dashboard/billing\n\n"
        "צוות מהמקור"
    )
    return f"מהמקור: תשובה על הדיווח שלכם, {month}", body


def _take_report_off(db: Session, report: Any, statement: Any, producer: Any) -> None:
    """The booking, or what was given back of it, leaves the charge."""
    month = billing_month.month_of(statement)
    before = billing_month.compute(db, producer, month).commission_agorot
    event: Any = db.get(BillableEvent, report.billable_event_id)
    if report.refunded_agorot is None:
        billing_ledger.void_reported(db, event)
    else:
        event.refunded_agorot = report.refunded_agorot
        db.flush()
    after = billing_month.compute(db, producer, month).commission_agorot
    report.amount_agorot = max(min(after - before, 0), -statement.total_agorot)
    statement.adjustment_agorot += report.amount_agorot
    billing_month.refresh_total(db, statement)


def accept_open(db: Session, statement: Any, producer: Any) -> None:
    """The business is leaving (services/billing_closing.py): every report it
    made and nobody answered is taken as it wrote it. The caller commits."""
    reports: Any = db.query(BillingAdjustment).filter_by(
        statement_id=statement.id, kind="dispute", status="open"
    )
    for report in reports:
        _take_report_off(db, report, statement, producer)
        report.status = "accepted"
        report.answered_at = utc_now()
    db.flush()


def answer_report(db: Session, report_id: UUID, *, accept: bool, answer: str) -> None:
    """Accept (the booking, or what was given back of it, leaves the charge) or
    reject, and tell the owner."""
    report: Any = db.get(BillingAdjustment, report_id)
    if report is None or report.kind != "dispute":
        raise ReportRefused("billing_report_not_found")
    statement = _locked_statement(db, report.statement_id)
    db.refresh(report)
    if report.status != "open":
        raise ReportRefused("billing_report_already_answered")
    producer: Any = db.get(Producer, statement.producer_id)
    if producer is None:  # its page is gone, and with it what it wrote
        raise ReportRefused("billing_statement_closed")
    if accept:
        _take_report_off(db, report, statement, producer)
    report.status = "accepted" if accept else "rejected"
    report.answer = answer
    report.answered_at = utc_now()
    owner = verified_owner(db, producer.id)
    if owner is not None:
        subject, body = build_answer_email(str(producer.name), statement, report)
        test = bool(owner.is_test or producer.is_test)
        enqueue_email(db, KIND_ANSWER, str(owner.email), subject, body, test_cause=test)
    db.commit()


def lower_statement(
    db: Session, statement_id: UUID, *, amount: int, reason: str, seen_total: int
) -> None:
    """Take `amount` agorot off, with a written reason. A second press carries
    the old total and is refused. `due` too: a business may have written to us
    in time, outside the dashboard."""
    ref = db.query(BillingStatement.producer_ref).filter_by(id=statement_id).scalar()
    if ref is not None:
        billing_account.lock_billing(db, ref)  # before the statement, as everywhere
    statement = _locked_statement(db, statement_id, ("sent", "due"))
    if statement.total_agorot != seen_total:
        raise ReportRefused("billing_statement_changed")
    if amount > statement.total_agorot - billing_account.given_back(db, statement):
        raise ReportRefused("billing_lower_too_much")
    row = BillingAdjustment(
        producer_id=statement.producer_id,
        producer_ref=statement.producer_ref,
        statement_id=statement.id,
        kind="manual",
        status="accepted",
        amount_agorot=-amount,
        reason=reason,
        answered_at=utc_now(),
    )
    db.add(row)
    if statement.status == "due":  # charged already: the account gets it back
        billing_account.credit(db, row)
        billing_payments.refresh_request(db, statement.producer_ref)
    statement.adjustment_agorot -= amount
    billing_month.refresh_total(db, statement)
    if statement.status == "due" and statement.total_agorot == 0:
        statement.status = "nothing_due"
    db.commit()
