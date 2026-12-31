# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_receipt_details
Purpose:  On whose name a business's receipts are issued, where they are
          emailed, and its dated consent to get them by email. Deletes them
          when the years the books must be kept are over.
Touches:  billing_receipt_details; reads billing_statements. The caller
          commits.
Does NOT: issue or send a receipt (no provider is chosen yet), or ask before
          charging is announced: closed while `pricing.BILLING_NOTICES_OPEN`
          is off, and for a business with no notice.
Related:  app/models/billing_accounts.py · app/routers/billing.py ·
          app/services/user_deletion.py · app/services/retention_purge.py
          (forget_old, nightly) · business terms §4 · /privacy.
History:  MEH-3180 (creation, 2026-12-24).
"""

from __future__ import annotations

from datetime import date
from typing import Any, Final
from uuid import UUID

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app import pricing
from app.limits import enforce_cap
from app.models.billing_accounts import (
    BillingLastLetter,
    BillingReceipt,
    BillingReceiptDetails,
    BillingStatement,
)
from app.models.billing_payments import BillingAccountEntry
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.schemas.billing import BillingReceiptDetailsIn
from app.services.billing_account import account_rows
from app.services.billing_track import open_notice
from app.services.capabilities import LAUNCH_STATE, billing_state
from app.utils.clock import ISRAEL_TZ, utc_now


# הוראות מס הכנסה (ניהול פנקסי חשבונות), התשל"ג-1973, «שמירת מערכת החשבונות»:
# seven years from the end of the tax year, or six from the day that year's
# return was filed, the later of the two. Read 29/12/2026 in a search result of
# https://www.nevo.co.il/law_html/law01/255_179.htm, not in the page itself.
YEARS_FROM_TAX_YEAR = 7
YEARS_FROM_RETURN = 6
# Tax year → the day its return was filed, ONLY when that was after the end of
# the next year: a return filed by then never makes the six years the later.
LATE_RETURNS: Final[dict[int, date]] = {}


class NotAskedYet(Exception):
    """This business was not told that it will be charged."""


class ConsentChanged(Exception):
    """The box was ticked under a wording that is no longer in force."""


def asked_for(db: Session, producer_id: Any) -> bool:
    """Whether this business is asked for the details at all."""
    return pricing.BILLING_NOTICES_OPEN and (
        billing_state(db, producer_id) != LAUNCH_STATE
        or open_notice(db, producer_id) is not None
    )


def in_force(db: Session, producer_id: Any) -> BillingReceiptDetails | None:
    return (
        db.query(BillingReceiptDetails)
        .filter(
            BillingReceiptDetails.producer_id == producer_id,
            BillingReceiptDetails.replaced_at.is_(None),
        )
        .first()
    )


def shown(db: Session, producer_id: Any) -> dict[str, Any] | None:
    """What the owner reads on the billing page."""
    row: Any = in_force(db, producer_id)
    if row is None:
        return None
    return {
        "payer_name": row.payer_name,
        "email": row.email,
        "consented_on": as_utc(row.consented_at).astimezone(ISRAEL_TZ).date(),
    }


def save_receipt_details(
    db: Session, producer: Producer, details: BillingReceiptDetailsIn, user_id: UUID
) -> None:
    """Record the details and the consent. Saying the same again changes nothing."""
    if not asked_for(db, producer.id):
        raise NotAskedYet
    if details.consent_version != pricing.RECEIPT_CONSENT_VERSION:
        raise ConsentChanged
    # One save at a time per business: two would both open a row.
    db.query(Producer.id).filter(Producer.id == producer.id).with_for_update().one()
    row: Any = in_force(db, producer.id)
    wanted = (details.payer_name, str(details.email), details.consent_version)
    if row and (row.payer_name, row.email, row.consent_version) == wanted:
        return
    kept = (
        db.query(BillingReceiptDetails)
        .filter(BillingReceiptDetails.producer_id == producer.id)
        .count()
    )
    enforce_cap(kept, "receipt_details")
    now = utc_now()
    if row:
        now = max(now, as_utc(row.consented_at))  # a server clock may step back
        row.replaced_at = now
        db.flush()  # the index allows one open row
    db.add(
        BillingReceiptDetails(
            producer_id=producer.id,
            payer_name=wanted[0],
            email=wanted[1],
            consent_version=wanted[2],
            consented_at=now,
            consented_by_user_id=user_id,
        )
    )
    db.flush()


def forget_unused(db: Session, producer_id: UUID) -> None:
    """The business is being deleted, or was. Books are kept seven years, but
    one that was never asked to pay got no receipt, so nothing of it stays. The
    details of one that was, or whose last summary is still on its way, are
    closed today: their years start to run."""
    on_its_way = (
        db.query(BillingLastLetter.statement_id)
        .filter(BillingLastLetter.statement_id == BillingStatement.id)
        .exists()
    )
    asked_to_pay = (
        db.query(BillingStatement.id)
        .filter(
            account_rows(BillingStatement, producer_id),
            or_(BillingStatement.sent_at.isnot(None), on_its_way),
            BillingStatement.commission_agorot
            + BillingStatement.subscription_fee_agorot
            > 0,
        )
        .first()
    )
    if asked_to_pay is None:
        db.query(BillingReceiptDetails).filter(
            account_rows(BillingReceiptDetails, producer_id)
        ).delete(synchronize_session=False)
        return
    row: Any = in_force(db, producer_id)
    if row is not None:
        row.replaced_at = max(utc_now(), as_utc(row.consented_at))
        db.flush()


def kept_until(tax_year: int) -> date:
    """The last day the books of this year must be kept."""
    seven = date(tax_year + YEARS_FROM_TAX_YEAR, 12, 31)
    filed = LATE_RETURNS.get(tax_year)
    if filed is None:
        return seven
    last_month = (filed.year + YEARS_FROM_RETURN, filed.month)
    # The 1st of the month after, so that 29 February needs no rule of its own.
    after = date(last_month[0] + last_month[1] // 12, last_month[1] % 12 + 1, 1)
    return max(seven, after)


def _last_used(db: Session, row: Any) -> date:
    """The last day a document could be issued on these details: the day they
    were replaced, or, for the last ones of a page that is gone, of the last
    money or document after that."""
    closed: date = as_utc(row.replaced_at).astimezone(ISRAEL_TZ).date()
    newer = db.query(BillingReceiptDetails.id).filter(
        BillingReceiptDetails.producer_ref == row.producer_ref,
        BillingReceiptDetails.id != row.id,
        or_(
            BillingReceiptDetails.replaced_at.is_(None),
            BillingReceiptDetails.replaced_at > row.replaced_at,
        ),
    )
    if newer.first() is not None:
        return closed
    later: list[Any] = [
        db.query(func.max(day)).filter(model.producer_ref == row.producer_ref).scalar()
        for model, day in (
            (BillingAccountEntry, BillingAccountEntry.happened_on),
            (BillingReceipt, BillingReceipt.issued_on),
        )
    ]
    last: date = max([closed, *(day for day in later if day is not None)])
    return last


def forget_old(db: Session, today: date) -> int:
    """Delete the details whose years are over. Never the ones in force, and
    nothing at all while nothing is charged. Commits."""
    if not pricing.billing_is_on():
        return 0
    old = [
        row
        for row in db.query(BillingReceiptDetails)
        .filter(BillingReceiptDetails.replaced_at.isnot(None))
        .with_for_update()
        if kept_until(_last_used(db, row).year) < today
    ]
    for row in old:
        db.delete(row)
    db.commit()
    return len(old)
