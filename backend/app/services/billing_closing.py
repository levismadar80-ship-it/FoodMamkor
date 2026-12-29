# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_closing
Purpose:  The last summary of a business whose page is being deleted: every
          month not summed up yet, and the running one up to today (MEH-3180).
Touches:  billing_statements, billing_adjustments, billing_last_letters and,
          through services/billing_account.py, the running account. The caller
          commits. Queues the summary in email_outbox, in that same commit;
          send_last_summaries() sends again the ones that did not arrive.
Does NOT: ask for the money: after a delete there is no address to send a
          bill to. Does NOT close the summary; its days to report run first
          (services/billing_month.py close_summaries, by `producer_ref`).
Related:  app/services/user_deletion.py · app/routers/admin.py (the callers) ·
          app/services/retention_purge.py (forget_addresses).
History:  MEH-3180 (creation, 2026-12-29).

Called after the business's open bookings were cancelled and while its owner is
still linked: later there is nobody to send it to. A failure never stops the
delete, and a summary that did not leave is never charged.

A page that ever had a booking, a subscription or a charge is not merged into another one
(app/routers/admin_owned_merge.py _was_live), so an account ends only here.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app import pricing
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingLastLetter,
    BillingStatement,
)
from app.models.email_outbox import EmailOutbox
from app.sentry import capture_background_exception
from app.services import (
    billing_account,
    billing_mail,
    billing_month,
    billing_payments,
    billing_receipt_details,
    billing_report,
    billing_track,
)
from app.services.billing_summary import Month
from app.services.email import send_email_result
from app.services.email_outbox import BILLING_LAST_KIND, enqueue_email
from app.utils.clock import israel_today, utc_now

logger = logging.getLogger(__name__)

# The address of a page that is gone is kept for its last summary only: three
# tries (a week, then two, after the first came back), and never longer than
# this from the day the page went. After that the summary is never charged.
LAST_TRIES = 3
ADDRESS_KEPT = timedelta(days=90)
UNDER_THE_SMALLEST = "בית העסק עזב לפני שהסכום הגיע לחיוב הקטן ביותר"


def hold_for_delete(db: Session, producer_id: Any) -> None:
    """Before the delete cancels a single booking: an admin's answer to a report
    takes the summary first and the booking second, and a delete that took them
    the other way round could be the one Postgres stops."""
    if pricing.BILLING_NOTICES_OPEN:
        billing_account.lock_billing(db, producer_id)
        _open_summaries(db, producer_id)


def _open_summaries(db: Session, producer_id: Any) -> list[Any]:
    """Not closed yet, locked."""
    rows: Any = (
        db.query(BillingStatement)
        .filter(
            BillingStatement.producer_id == producer_id,
            BillingStatement.status.in_(("draft", "sent")),
        )
        .order_by(BillingStatement.month)
        .with_for_update()
        .populate_existing()
        .all()
    )
    return list(rows)


def close_account(db: Session, producer: Any) -> None:
    """Sum up what the business still owes, and queue the emails that tell its
    owner. They leave once the delete is committed, and only if it is."""
    if not pricing.BILLING_NOTICES_OPEN or producer.is_test:
        return
    db.flush()  # the caller's errors stay the caller's
    try:
        with db.begin_nested():
            _close_months(db, producer)
            db.flush()
    except Exception as exc:  # noqa: BLE001 — the owner's delete goes on
        capture_background_exception(exc, task="billing_closing")


def last_summary_left(db: Session, statement_id: Any) -> None:
    """The mail queue sent it just now (services/email_outbox.py). One that
    never leaves stays a draft of nobody, and is never charged."""
    statement = (
        db.query(BillingStatement)
        .filter_by(id=statement_id, status="draft")
        .with_for_update()
        .first()
    )
    if statement is not None:
        billing_month.told(statement)


def _forgive(db: Session, producer: Any, told: list[Any], owed: int) -> None:
    """§4 «small»: a business that leaves before its charges reach the smallest
    one does not pay them, not even what was charged or told already. `owed` =
    what is left of them after its credits: only that is forgiven, or the
    credit would be given a second time."""
    for row in sorted(told, key=lambda row: row.month, reverse=True):
        cut = min(row.total_agorot, owed)
        if cut <= 0:
            continue
        owed -= cut
        db.add(
            BillingAdjustment(
                producer_id=row.producer_id,
                producer_ref=row.producer_ref,
                statement_id=row.id,
                kind="manual",
                status="accepted",
                amount_agorot=-cut,
                reason=UNDER_THE_SMALLEST,
                answered_at=utc_now(),
            )
        )
        row.adjustment_agorot -= cut
        billing_month.refresh_total(db, row)
        if row.total_agorot == 0:
            row.status = "nothing_due"
    if owed > 0:
        charge: Any = billing_payments.last_charge(db, producer.id)
        billing_account.add_account_entry(
            db, charge, kind="credit", source=f"left:{producer.id}", amount=-owed
        )
        billing_payments.refresh_request(db, producer.id)


def _keep_address(db: Session, statement: Any, letter: Any) -> None:
    if not letter.test:
        statement.bounces = 0  # the tries of a page that is gone start here
        db.add(
            BillingLastLetter(
                statement_id=statement.id,
                email=letter.address,
                business=letter.business,
            )
        )


def _close_months(db: Session, producer: Any) -> None:
    billing_account.lock_billing(db, producer.id)
    billing_month.credit_cancelled(db, producer.id)
    rows = _open_summaries(db, producer.id)
    told = [row for row in rows if row.status == "sent"]
    for row in told:
        # Nobody can answer a report once the page is gone, and an unanswered
        # one would hold its month for ever. What the business wrote is taken.
        billing_report.accept_open(db, row, producer)
        billing_month.drop_cancelled(db, row, producer)
    drafts = [row for row in rows if row.status == "draft"]
    for row in drafts:
        billing_month.count_again(db, row, producer)
    today = israel_today()
    drafts += billing_month.write_missing(
        db, producer, before=Month(today.year, today.month).next()
    )
    charged = billing_account.balance(db, producer.id)
    charged += sum(row.total_agorot for row in told)
    prices = billing_track.price_list_for(db, producer.id, today)
    whole = charged + sum(row.total_agorot for row in drafts)
    if whole < prices.min_charge_agorot:
        if charged >= 0:
            _forgive(db, producer, told, charged)  # a draft is simply never told
            return
        # A credit pays for the drafts too, so they are told and charged to it.
        _forgive(db, producer, told + drafts, whole)
    for row in drafts:
        letter = (
            billing_month.write_letter(db, row, producer, leaving=True)
            if row.status == "draft"
            else None
        )
        if letter is not None:
            enqueue_email(
                db,
                BILLING_LAST_KIND,
                letter.address,
                letter.subject,
                letter.body,
                test_cause=letter.test,
                row_id=row.id,
            )
            _keep_address(db, row, letter)
    for row in told:
        # Sent before the delete, and it may still come back.
        letter = (
            billing_month.write_letter(db, row, producer, leaving=True)
            if row.total_agorot > 0
            else None
        )
        if letter is not None:
            _keep_address(db, row, letter)


# ---------- a last summary that did not arrive ----------


def _letter_again(db: Session, statement: Any) -> billing_month.SummaryLetter | None:
    """The last summary again, to the address kept for it. None = nobody to
    send it to any more."""
    kept: Any = db.get(BillingLastLetter, statement.id)
    if kept is None or statement.bounces >= LAST_TRIES:
        return None
    if not billing_mail.bounces_are_reported():
        return None
    return billing_month.letter_to(
        statement, str(kept.business), str(kept.email), leaving=True
    )


def _send_last(db: Session, statement_id: Any) -> bool:
    statement: Any = (
        db.query(BillingStatement)
        .filter_by(id=statement_id, status="draft", producer_id=None)
        .with_for_update(skip_locked=True)
        .populate_existing()
        .first()
    )
    if statement is None or not billing_mail.may_send(statement):
        return False
    letter = _letter_again(db, statement)
    if letter is None:
        return False
    outcome = send_email_result(
        letter.address,
        letter.subject,
        letter.body,
        kind=BILLING_LAST_KIND,
        test_cause=letter.test,
    )
    if outcome != "sent":
        logger.error("[BILLING-LAST] not sent: %s", outcome)
        return False
    billing_month.told(statement)
    return True


def send_last_summaries(db: Session) -> int:
    """The daily run: the last summary of a page that is gone, when it came
    back or never left. One the mail queue still holds is the queue's."""
    in_the_queue = (
        db.query(EmailOutbox.id)
        .filter(EmailOutbox.id == BillingStatement.id, EmailOutbox.outcome == "pending")
        .exists()
    )
    waiting = (
        db.query(BillingStatement.id)
        .filter(
            BillingStatement.status == "draft",
            BillingStatement.producer_id.is_(None),
            BillingStatement.total_agorot > 0,
            ~in_the_queue,
        )
        .order_by(BillingStatement.month)
    )
    sent = 0
    for (statement_id,) in waiting.all():
        try:
            sent += _send_last(db, statement_id)
            db.commit()
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_closing.send")
    return sent


def forget_addresses(db: Session, now: datetime) -> int:
    """Delete the address once its summary closed, was given up on, or the page
    has been gone for ADDRESS_KEPT. Runs nightly, also with billing off."""
    over: Any = (
        db.query(BillingLastLetter, BillingStatement)
        .join(BillingStatement, BillingStatement.id == BillingLastLetter.statement_id)
        .filter(
            or_(
                BillingLastLetter.created_at < now - ADDRESS_KEPT,
                BillingStatement.status.notin_(("draft", "sent")),
                BillingStatement.bounces >= LAST_TRIES,
            )
        )
        .with_for_update()
        .populate_existing()
        .all()
    )
    never_told = set()
    for letter, statement in over:
        if statement.status == "draft":
            never_told.add(statement.producer_ref)
            logger.error(
                "[BILLING-LAST] gave up on %s: %s agorot are never charged",
                statement.id,
                statement.total_agorot,
            )
        db.delete(letter)
    db.flush()
    for producer_ref in never_told:
        # Kept for a payment that will not come now.
        billing_receipt_details.forget_unused(db, producer_ref)
    db.commit()
    return len(over)
