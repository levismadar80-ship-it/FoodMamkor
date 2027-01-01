# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_account
Purpose:  The running account of one business (MEH-3180): writes a charge when
          a monthly statement closes, a credit when money comes off after that,
          and says what the business owes now.
Touches:  billing_account_entries (adds rows, never changes one),
          billing_adjustments. The caller commits.
Does NOT: ask for money (services/billing_payments.py), compute a month
          (services/billing_month.py), or send anything.
Related:  app/models/billing_payments.py · services/billing_month.py (the
          daily run that calls it) · business terms §4 «small».
History:  MEH-3180 (creation, 2026-12-29).

What a business owes is the sum of its rows, so a small month simply waits in
the sum, and money left over goes on to the next bills by itself. A row is
unique by its kind and what it is about: the same close, credit or payment
written twice is one row.
"""

from __future__ import annotations

from datetime import date
from typing import Any
from uuid import UUID

from sqlalchemy import and_, func, or_
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import BillingAdjustment, BillingTrack
from app.models.billing_payments import BillingAccountEntry
from app.utils.clock import israel_today


class EntryMismatch(Exception):
    """The same reference was already written with another sum or business."""


def account_rows(model: Any, producer_id: Any) -> Any:
    """The business's own rows, also after it was deleted. `producer_id` is
    the id it had: a row's `producer_ref`, never its emptied `producer_id`."""
    if producer_id is None:  # would match every deleted business at once
        raise ValueError("a deleted business is looked up by its producer_ref")
    return or_(
        model.producer_id == producer_id,
        and_(model.producer_id.is_(None), model.producer_ref == producer_id),
    )


def was_billed(db: Session, producer_id: Any) -> bool:
    """Did this page ever have something to charge for: a booking, also one
    that was cancelled, a subscription, or a line in its account?"""
    rows = (
        db.query(model.id).filter(account_rows(model, producer_id))
        for model in (BillableEvent, BillingAccountEntry)
    )
    subscribed = db.query(BillingTrack.id).filter(
        account_rows(BillingTrack, producer_id), BillingTrack.track != "commission"
    )
    return any(found.first() is not None for found in (*rows, subscribed))


def lock_billing(db: Session, producer_id: Any) -> None:
    """One change to an account at a time."""
    db.query(BusinessBilling.producer_id).filter(
        BusinessBilling.producer_id == producer_id
    ).with_for_update().first()


def total(db: Session, producer_id: Any, *kinds: str) -> int:
    """The sum of the business's rows, of these kinds or of all."""
    query = db.query(func.coalesce(func.sum(BillingAccountEntry.amount_agorot), 0))
    query = query.filter(account_rows(BillingAccountEntry, producer_id))
    if kinds:
        query = query.filter(BillingAccountEntry.kind.in_(kinds))
    return int(query.scalar() or 0)


def balance(db: Session, producer_id: Any) -> int:
    """What the business owes, in agorot. Negative = money in its favour."""
    return total(db, producer_id)


def add_account_entry(  # noqa: PLR0913 — the facts of one row, keyword-only
    db: Session,
    owner: Any,
    *,
    kind: str,
    source: str,
    amount: int,
    happened_on: date | None = None,
    request_id: UUID | None = None,
    way: str | None = None,
) -> tuple[Any, bool]:
    """Write one row, once. (row, whether it is new). `owner` is any billing
    row of the business: it carries both of its ids."""
    values = {
        "producer_id": owner.producer_id,
        "producer_ref": owner.producer_ref,
        "kind": kind,
        "source": source,
        "amount_agorot": amount,
        "happened_on": happened_on or israel_today(),
        "request_id": request_id,
        "way": way,
    }
    added = db.execute(
        insert(BillingAccountEntry)
        .values(**values)
        .on_conflict_do_nothing(constraint="uq_billing_account_entries_source")
        .returning(BillingAccountEntry.id)
    ).scalar()
    row: Any = db.query(BillingAccountEntry).filter_by(kind=kind, source=source).one()
    if (row.producer_ref, row.amount_agorot) != (owner.producer_ref, amount):
        raise EntryMismatch
    return row, added is not None


def charge(db: Session, statement: Any) -> None:
    """The statement closed with something to pay."""
    if statement.total_agorot:
        add_account_entry(
            db,
            statement,
            kind="charge",
            source=str(statement.id),
            amount=statement.total_agorot,
        )


def credit(db: Session, adjustment: Any) -> None:
    """An accepted correction to a statement that was already charged."""
    db.flush()  # the correction's id
    if adjustment.amount_agorot:
        add_account_entry(
            db,
            adjustment,
            kind="credit",
            source=str(adjustment.id),
            amount=adjustment.amount_agorot,
        )


def given_back(db: Session, statement: Any) -> int:
    """How much of a closed statement was credited since, as a positive sum."""
    found = (
        db.query(func.coalesce(func.sum(BillingAdjustment.amount_agorot), 0))
        .filter(
            BillingAdjustment.statement_id == statement.id,
            BillingAdjustment.kind == "refund",
            BillingAdjustment.status == "accepted",
        )
        .scalar()
    )
    return -int(found or 0)


def can_come_off(db: Session, statement: Any) -> int:
    """The most that can still be taken off a statement. Of a charged one,
    never more than the account's charges less its credits: a business that
    left was forgiven a small debt (services/billing_closing.py), and what was
    forgiven is not given back as money."""
    left: int = statement.total_agorot - given_back(db, statement)
    if statement.status != "due":
        return left
    kept = total(db, statement.producer_ref, "charge", "credit")
    return max(min(left, kept), 0)
