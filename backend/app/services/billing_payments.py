# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_payments
Purpose:  The bills a business is asked to pay, one open at a time, and the
          payments the admin writes down (MEH-3180).
Touches:  billing_payment_requests, billing_account_entries (through
          services/billing_account.py). The caller commits, except
          open_requests(), which commits once per business.
Does NOT: send a bill or a reminder, or talk to a payment company
          (services/billing_provider.py). Whoever sends a bill calls
          mark_sent(), and only then its days begin. Does NOT close anything to
          a business that owes (services/billing_debt.py).
Related:  app/pricing.py payments_are_open(), BILL_DUE_DAYS ·
          app/routers/billing_payments.py.
History:  MEH-3180 (creation, 2026-12-29).

A bill is for everything the business owes that day. When that sum moves (a
new month, a credit, a part paid) the open bill is closed and another one
replaces it, so there is never a second request for the same debt. A bill is
«paid» only once everything charged up to it is covered and money arrived for
it: a smaller payment leaves a new bill for the rest, with the same last day.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app import pricing
from app.models.billing_payments import BillingAccountEntry, BillingPaymentRequest
from app.models.models import Producer
from app.sentry import capture_background_exception
from app.services import billing_account, billing_debt, billing_track
from app.utils.clock import israel_today, utc_now

DELETED_NAME = "בית עסק שנמחק"


class PaymentRefused(Exception):
    """The payment cannot be written; `code` says why."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Payment:
    amount: int
    paid_on: date
    way: str
    # Its own number, so that writing it twice is one payment.
    reference: str
    # The bill it was made for, when it names one.
    request_id: UUID | None = None
    # The payment company that told of it. None = the admin wrote it down.
    provider: str | None = None


# ---------- the bill ----------


def open_request(db: Session, producer_id: Any) -> Any:
    return (
        db.query(BillingPaymentRequest)
        .filter(
            billing_account.account_rows(BillingPaymentRequest, producer_id),
            BillingPaymentRequest.status == "open",
        )
        .populate_existing()
        .first()
    )


def last_charge(db: Session, producer_id: Any) -> Any:
    return (
        db.query(BillingAccountEntry)
        .filter(
            billing_account.account_rows(BillingAccountEntry, producer_id),
            BillingAccountEntry.kind == "charge",
        )
        .order_by(
            BillingAccountEntry.happened_on.desc(),
            BillingAccountEntry.created_at.desc(),
        )
        .first()
    )


def _money_since(db: Session, request: Any) -> int:
    """What arrived since this bill was opened, less what was reversed."""
    found = (
        db.query(func.coalesce(func.sum(BillingAccountEntry.amount_agorot), 0))
        .filter(
            BillingAccountEntry.producer_ref == request.producer_ref,
            BillingAccountEntry.kind.in_(("payment", "reversal")),
            BillingAccountEntry.created_at > request.created_at,
        )
        .scalar()
    )
    return -int(found or 0)


def refresh_request(db: Session, producer_id: Any) -> Any:
    """Make the open bill say what the business owes now, and return it, or
    None when there is nothing to ask for. Called after every row that is
    added to the account."""
    if not pricing.payments_are_open():
        return None
    billing_account.lock_billing(db, producer_id)
    owed = billing_account.balance(db, producer_id)
    charged = billing_account.total(db, producer_id, "charge")
    request = open_request(db, producer_id)
    last = last_charge(db, producer_id)
    # A test business is never asked, also one marked after it was charged.
    producer: Any = last and last.producer_id and db.get(Producer, last.producer_id)
    test = bool(producer and producer.is_test)
    if request is not None:
        asked = (request.amount_agorot, request.charged_through_agorot)
        if asked == (owed, charged) and not test:
            return request
        settled = charged - owed >= request.charged_through_agorot
        paid = settled and _money_since(db, request) > 0
        request.status = "paid" if paid else "cancelled"
        db.flush()  # one open bill at a time
    # §4 «small»: less than this waits, in the sum, for the next month.
    prices = billing_track.price_list_for(db, producer_id, israel_today())
    if last is None or test or owed < prices.min_charge_agorot:
        return None
    request = BillingPaymentRequest(
        producer_id=last.producer_id,
        producer_ref=last.producer_ref,
        statement_id=UUID(last.source),
        amount_agorot=owed,
        charged_through_agorot=charged,
    )
    db.add(request)
    db.flush()
    return request


def open_requests(db: Session) -> int:
    """The daily run: every bill says what is owed today. How many are open."""
    if not pricing.payments_are_open():
        return 0
    owing = (
        db.query(BillingAccountEntry.producer_ref)
        .group_by(BillingAccountEntry.producer_ref)
        .having(func.sum(BillingAccountEntry.amount_agorot) > 0)
    )
    # Also a bill that a credit has covered since.
    asked_already = db.query(BillingPaymentRequest.producer_ref).filter(
        BillingPaymentRequest.status == "open"
    )
    asked = 0
    for (producer_ref,) in owing.union(asked_already).all():
        try:
            asked += refresh_request(db, producer_ref) is not None
            db.commit()
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_payments.open")
    return asked


def mark_sent(db: Session, request: Any) -> None:
    """The bill reached the business: its days to pay begin today. What is left
    of a bill that was sent already keeps that bill's last day."""
    if request.sent_at is not None or request.status != "open":
        return
    earlier = (
        db.query(func.min(BillingPaymentRequest.due_on))
        .filter(
            BillingPaymentRequest.producer_ref == request.producer_ref,
            BillingPaymentRequest.charged_through_agorot
            == request.charged_through_agorot,
        )
        .scalar()
    )
    request.sent_at = utc_now()
    request.due_on = earlier or israel_today() + timedelta(days=pricing.BILL_DUE_DAYS)
    db.flush()


# ---------- the payment ----------


def _own_request(db: Session, producer_id: Any, request_id: UUID) -> Any:
    found = (
        db.query(BillingPaymentRequest)
        .filter(
            billing_account.account_rows(BillingPaymentRequest, producer_id),
            BillingPaymentRequest.id == request_id,
        )
        .first()
    )
    if found is None:
        raise PaymentRefused("billing_payment_other_bill")
    return found


def _source(db: Session, payment: Payment) -> str:
    """The payment's own name in the account. A payment the admin took back
    frees its reference: «transfer:88», and after a reversal «transfer/2:88».
    One the payment company told of keeps its name: told again, it is the same."""
    if payment.provider:
        return f"{payment.provider}:{payment.reference}"
    attempt = 1
    while True:
        way = payment.way if attempt == 1 else f"{payment.way}/{attempt}"
        source = f"{way}:{payment.reference}"
        row = (
            db.query(BillingAccountEntry.id)
            .filter_by(kind="payment", source=source)
            .first()
        )
        if row is None or not _is_reversed(db, row.id):
            return source
        attempt += 1


def _is_reversed(db: Session, payment_id: Any) -> bool:
    found = db.query(BillingAccountEntry.id).filter_by(
        kind="reversal", source=str(payment_id)
    )
    return found.first() is not None


def record_payment(db: Session, producer_id: Any, payment: Payment) -> tuple[Any, bool]:
    """Write money that arrived. (its row, whether it is new). The same
    reference again is the same payment; with another sum it is refused. Money
    over what is owed stays in the business's favour for the next bills."""
    if not pricing.payments_are_open():
        raise PaymentRefused("billing_payments_closed")
    if payment.paid_on > israel_today():
        raise PaymentRefused("billing_payment_future")
    billing_account.lock_billing(db, producer_id)
    owner = last_charge(db, producer_id)
    if owner is None:
        raise PaymentRefused("billing_payment_nothing_charged")
    request = (
        _own_request(db, producer_id, payment.request_id)
        if payment.request_id
        else open_request(db, producer_id)
    )
    try:
        row, new = billing_account.add_account_entry(
            db,
            owner,
            kind="payment",
            source=_source(db, payment),
            amount=-payment.amount,
            happened_on=payment.paid_on,
            request_id=request.id if request else None,
            way=payment.way,
        )
    except billing_account.EntryMismatch:
        raise PaymentRefused("billing_payment_reference_used") from None
    if row.happened_on != payment.paid_on and not payment.provider:
        # One reference on two days is two payments, or a typing mistake.
        raise PaymentRefused("billing_payment_reference_used")
    refresh_request(db, producer_id)
    return row, new


def reverse_payment(db: Session, payment_id: UUID) -> Any:
    """A payment written by mistake: a row that takes it back. The payment
    itself stays as it was written. Returns the payment's row."""
    if not pricing.payments_are_open():
        raise PaymentRefused("billing_payments_closed")
    row: Any = db.get(BillingAccountEntry, payment_id)
    if row is None or row.kind != "payment":
        raise PaymentRefused("billing_payment_not_found")
    billing_account.lock_billing(db, row.producer_ref)
    if not _is_reversed(db, row.id):
        billing_debt.forget_covered(db, row.producer_ref)
    billing_account.add_account_entry(
        db, row, kind="reversal", source=str(row.id), amount=-row.amount_agorot
    )
    request: Any = row.request_id and db.get(BillingPaymentRequest, row.request_id)
    if request and request.status == "paid":
        request.status = "cancelled"
        db.flush()
    refresh_request(db, row.producer_ref)
    return row


# ---------- the admin's list ----------


def list_accounts(db: Session) -> list[dict[str, Any]]:
    """Every business that was ever charged: what it owes, the open bill's last
    day, and its payments, newest first. The one that owes most is first."""
    entries: Any = (
        db.query(BillingAccountEntry).order_by(BillingAccountEntry.created_at).all()
    )
    refs = {row.producer_ref for row in entries}
    names: Any = db.query(Producer.id, Producer.name).filter(Producer.id.in_(refs))
    due: Any = db.query(
        BillingPaymentRequest.producer_ref, BillingPaymentRequest.due_on
    ).filter(BillingPaymentRequest.status == "open")
    name_of, due_of = dict(names.all()), dict(due.all())
    accounts: dict[Any, dict[str, Any]] = {}
    undone = {row.source for row in entries if row.kind == "reversal"}
    for row in entries:
        account = accounts.setdefault(
            row.producer_ref,
            {
                "producer_ref": row.producer_ref,
                "business": name_of.get(row.producer_ref, DELETED_NAME),
                "balance_agorot": 0,
                "due_on": due_of.get(row.producer_ref),
                "payments": [],
            },
        )
        account["balance_agorot"] += row.amount_agorot
        if row.kind == "payment":
            account["payments"].insert(
                0,
                {
                    "id": row.id,
                    "amount_agorot": -row.amount_agorot,
                    "paid_on": row.happened_on,
                    "way": row.way,
                    "reference": row.source.partition(":")[2],
                    "reversed": str(row.id) in undone,
                },
            )
    return sorted(
        accounts.values(), key=lambda a: (-a["balance_agorot"], a["business"])
    )
