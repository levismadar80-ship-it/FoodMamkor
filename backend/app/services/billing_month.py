# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3180 PR)
"""
Module:   billing_month
Purpose:  The monthly summary business terms §4 «dispute» promises before a charge:
          computes what each billed business owes for the month that ended,
          emails it, and closes it when its days to report have passed.
Touches:  billing_statements, billing_adjustments; reads billing_tracks,
          billing_notices, billable_events, business_billing. A month that
          closes is a charge in the running account
          (services/billing_account.py). Sends the summary through Resend.
Does NOT: take money (services/billing_payments.py), or run while
          pricing.BILLING_NOTICES_OPEN is False. Does NOT take or answer a report (services/billing_report.py).
Related:  app/services/billing_statement.py (the arithmetic) ·
          app/models/billing_accounts.py · docs/PRICING.md · business terms §4.
History:  MEH-3180 (stage 4, 2026-12-24).

A statement goes draft → sent → due, or nothing_due. `sent_at` is written only
after the mail service took the email, because the days to report run from it.
A summary that could not be sent stays a draft, is tried again the next day,
and is never charged. A month with nothing to pay gets no email.
"""

from __future__ import annotations

import logging
from datetime import date, timedelta
from typing import Any, NamedTuple

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app import pricing
from app.config import settings
from app.models.billing import BillableEvent, BusinessBilling
from app.models.billing_accounts import (
    BillingAdjustment,
    BillingNotice,
    BillingStatement,
    BillingTrack,
)
from app.models.models import Producer
from app.models.utc_datetime import as_utc
from app.sentry import capture_background_exception
from app.services.business_owner import verified_owner
from app.services import (
    billing_account,
    billing_bills,
    billing_mail,
    billing_payments,
    billing_provider,
    billing_statement,
    billing_track,
)
from app.services.billing_notice import (
    _joiner_months,  # noqa: PLC2701 — one count of the months a joiner gets
    _notice_day,  # noqa: PLC2701 — one way to write a date in the billing emails
    _price_text,  # noqa: PLC2701 — and one way to write an amount
)
from app.services.billing_refund import left_after_refund
from app.services.billing_statement import Account, Booking, Statement, Subscription
from app.services.billing_summary import Month
from app.services.email import send_email_result
from app.services.email_dates import HEBREW_MONTHS
from app.services.hebrew_calendar import is_rest_day
from app.services.job_heartbeat import (
    BILLING_MONTH_CRON,
    BILLING_MONTH_TZ,
    cron_monitor_config,
    heartbeat,
)
from app.utils.clock import ISRAEL_TZ, israel_today, utc_now
from fastapi import HTTPException, Query
from app.api_errors import api_error_detail

logger = logging.getLogger(__name__)

KIND_SUMMARY = "billing_month"
# The states that may have a month to sum up. `unpaid` still owes for what it
# receives, and `page_only` for the days before its approved track ended.
BILLED_STATES = ("active", "unpaid", billing_track.STOPPED_STATE)
LONGEST_MONTH = 31
CANCELLED_AFTER_SUMMARY = "הזמנות שבוטלו אחרי שהסיכום נשלח"


def month_of(statement: Any) -> Month:
    return Month(statement.month.year, statement.month.month)


def month_words(month: Month) -> str:
    return f"{HEBREW_MONTHS[month.month - 1]} {month.year}"


# ---------- what the calculation is given ----------


def billed_from(db: Session, producer_id: Any) -> date | None:
    """The first day that can be charged: the day after the start notice, and
    never a day before the charging began for everyone: until then the site
    says that nothing is charged, whatever a notice said."""
    if pricing.CHARGING_FROM is None:
        return None
    notice: Any = (
        db.query(BillingNotice)
        .filter(
            BillingNotice.producer_id == producer_id,
            BillingNotice.kind == "start",
            BillingNotice.ends_on.isnot(None),
        )
        .first()
    )
    if notice is None:
        return None
    return max(billing_track.first_day(notice), pricing.CHARGING_FROM)


def _joiner_months_used(db: Session, producer: Any, month: Month) -> int:
    """Reduced months charged before `month`. The rate goes on until the notice
    that ends it has run out (§4 «early»), so without one the last month is
    never counted as used."""
    used = int(
        db.query(func.count(BillingStatement.id))
        .filter(
            BillingStatement.producer_id == producer.id,
            BillingStatement.uses_joiner_month.is_(True),
            BillingStatement.month < month.start().date(),
        )
        .scalar()
        or 0
    )
    all_months = _joiner_months(producer)
    notified = billing_track.joiner_rate_ended(db, month.start().date())
    if notified.filter(BillingNotice.producer_id == producer.id).first() is not None:
        # Even if one of them was lowered to nothing since: the business was
        # told in writing that the rate ends, and may have chosen a plan.
        return max(used, all_months)
    return min(used, all_months - 1)


def account_for(db: Session, producer: Any, month: Month) -> Account:
    """The business as the calculation of `month` sees it."""
    tracks: Any = (
        db.query(BillingTrack)
        .filter(
            BillingTrack.producer_id == producer.id,
            BillingTrack.track.in_(billing_track.OFFERED_TRACKS),
        )
        .order_by(BillingTrack.starts_on)
        .all()
    )
    return Account(
        joined_on=billing_track.joined_on(producer),
        billed_from=billed_from(db, producer.id),
        launch_over_from=pricing.LAUNCH_OVER_FROM,
        joiner_months_used=_joiner_months_used(db, producer, month),
        subscriptions=tuple(
            Subscription(t.track, t.starts_on, t.ends_before, t.price_list_version)
            for t in tracks
            if t.track != "commission"
        ),
        approved=tuple((t.starts_on, t.ends_before) for t in tracks),
        told=billing_track.lists_told(db, producer.id),
    )


def booking_of(event: Any) -> Booking:
    quantity, base, fee = left_after_refund(event)
    return Booking(
        kind=event.kind,
        occurred_at=as_utc(event.occurred_at),
        quantity=quantity,
        base_amount_agorot=base,
        fee_agorot=fee,
        price_list_version=event.price_list_version,
        status=event.status,
    )


def events_of(db: Session, producer_id: Any, month: Month) -> Any:
    """The ledger rows of one business in one Israel month, voided ones too."""
    return (
        db.query(BillableEvent)
        .filter(
            BillableEvent.producer_id == producer_id,
            BillableEvent.occurred_at >= month.start(),
            BillableEvent.occurred_at < month.next().start(),
        )
        # Which bookings are under the free amount depends on this order.
        .order_by(BillableEvent.occurred_at, BillableEvent.id)
    )


def compute(db: Session, producer: Any, month: Month) -> Statement:
    """What the business owes for `month`, from the rows that count now."""
    rows = [booking_of(e) for e in events_of(db, producer.id, month)]
    return billing_statement.monthly_statement(
        month, rows, account_for(db, producer, month)
    )


# ---------- the statement ----------


def _least(statement: Any) -> int:
    return pricing.PRICE_LISTS[statement.price_list_version].min_charge_agorot


def refresh_total(db: Session, statement: Any) -> None:
    """Keep the total and the reduced month in step with the corrections. A
    month left with less than the smallest charge, also by what was credited
    after it closed, is not one of the joiner's months, as when it is first
    counted (billing_statement.monthly_statement)."""
    commission = statement.commission_agorot + statement.adjustment_agorot
    statement.total_agorot = commission + statement.subscription_fee_agorot
    if commission - billing_account.given_back(db, statement) < _least(statement):
        statement.uses_joiner_month = False


def fill_statement(
    db: Session, statement: Any, computed: Statement, adjustment: int = 0
) -> None:
    statement.price_list_version = computed.price_list_version
    statement.bookings = computed.bookings
    statement.value_agorot = computed.value_agorot
    statement.threshold_agorot = computed.threshold_agorot
    statement.commission_agorot = computed.commission_agorot
    statement.subscription_fee_agorot = computed.subscription_fee_agorot
    statement.adjustment_agorot = max(adjustment, -computed.total_agorot)
    statement.uses_joiner_month = computed.uses_joiner_month
    refresh_total(db, statement)
    statement.status = "nothing_due" if statement.total_agorot == 0 else "draft"


def _lowered_by_hand(db: Session, statement: Any) -> int:
    """What the admin took off, 0 or less. A booking cancelled since is not
    here: counting again leaves it out by itself."""
    found = (
        db.query(func.coalesce(func.sum(BillingAdjustment.amount_agorot), 0))
        .filter(
            BillingAdjustment.statement_id == statement.id,
            BillingAdjustment.kind == "manual",
            BillingAdjustment.status == "accepted",
            BillingAdjustment.reason != CANCELLED_AFTER_SUMMARY,
        )
        .scalar()
    )
    return int(found or 0)


def count_again(db: Session, statement: Any, producer: Any) -> None:
    """A draft may have waited for days, or come back after it was told: count
    again before it is told. What the admin already took off stays off."""
    computed = compute(db, producer, month_of(statement))
    fill_statement(db, statement, computed, _lowered_by_hand(db, statement))


def _missing_months(db: Session, producer: Any, before: Month) -> list[Month]:
    """The months since charging began, up to `before`, that have no statement,
    oldest first: a month's reduced rate depends on the ones before it. A month
    with no approved day gets none: there is nothing to sum up."""
    producer_id = producer.id
    first = billed_from(db, producer_id)
    if first is None:
        return []
    known = {
        day
        for (day,) in db.query(BillingStatement.month).filter(
            BillingStatement.producer_id == producer_id
        )
    }
    month, missing = Month(first.year, first.month), []
    account = account_for(db, producer, month)
    while month.start() < before.start():
        if month.start().date() not in known and account.has_counted_day(month):
            missing.append(month)
        month = month.next()
    return missing


def write_missing(db: Session, producer: Any, before: Month) -> list[Any]:
    """The statements of one business's months up to `before` that had none."""
    written = []
    for month in _missing_months(db, producer, before):
        row = BillingStatement(producer_id=producer.id, month=month.start().date())
        fill_statement(db, row, compute(db, producer, month))
        db.add(row)
        db.flush()
        written.append(row)
    return written


def write_statements(db: Session) -> int:
    """Write the statement of every finished month that has none."""
    today = israel_today()
    billed = (
        db.query(Producer)
        .join(BusinessBilling, BusinessBilling.producer_id == Producer.id)
        .filter(BusinessBilling.state.in_(BILLED_STATES), Producer.is_test.is_(False))
        .order_by(Producer.id)
        .all()
    )
    written = 0
    for producer in billed:
        try:
            with db.begin_nested():
                written += len(
                    write_missing(db, producer, Month(today.year, today.month))
                )
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="billing_month.write")
    db.commit()
    return written


def build_summary_email(
    business: str, statement: Any, report_until: date, *, leaving: bool = False
) -> tuple[str, str]:
    """(subject, body) of one month's summary. `leaving` = the page is being
    deleted, so there is no screen left to send the business to."""
    month = month_words(month_of(statement))
    total = _price_text(statement.total_agorot)
    lines = []
    if statement.commission_agorot:
        lines.append(f"עמלה: {_price_text(statement.commission_agorot)}")
    if statement.subscription_fee_agorot:
        lines.append(f"דמי מנוי: {_price_text(statement.subscription_fee_agorot)}")
    lines.append(f"סך הכול לתשלום: {total}")
    report = ""
    if statement.commission_agorot:
        report = (
            "יש ברשימה הזמנה שלא התקיימה? אפשר לדווח עליה עד "
            f"{_notice_day(report_until)}, כולל. לא נחייב עליה עד שנבדוק, "
            "ואם לא התקיימה נוריד אותה מהסכום לתשלום.\n\n"
        )
    count = statement.bookings
    counted = "נספרה הזמנה אחת" if count == 1 else f"נספרו {count} הזמנות"
    if count == 0:
        counted = "לא נספרו הזמנות בתשלום"
    value = f" בסכום של {_price_text(statement.value_agorot)}" if count else ""
    details = (
        ""
        if leaving
        else f"לפירוט המלא: {settings.frontend_url}/he/producer/dashboard/billing\n\n"
    )
    body = (
        f"שלום {business},\n\n"
        f"זה הסיכום של {month}. עוד לא חויבתם, ואין צורך לעשות דבר עכשיו.\n\n"
        f"{counted}{value} דרך מהמקור.\n" + "\n".join(lines) + f"\n\n{report}"
        "הסיכום הזה הוא לא קבלה. קבלה תישלח אחרי התשלום.\n\n"
        f"{details}צוות מהמקור"
    )
    return f"מהמקור: הסיכום של {month}, {total}", body


def _send_statement(db: Session, statement_id: Any) -> bool:
    """Send one draft. The row stays locked until the answer is written, so a
    second worker skips it."""
    statement: Any = (
        db.query(BillingStatement)
        .filter(BillingStatement.id == statement_id, BillingStatement.status == "draft")
        .with_for_update(skip_locked=True)
        .populate_existing()
        .first()
    )
    producer: Any = db.get(Producer, statement.producer_id) if statement else None
    if producer is None or not billing_mail.may_send(statement):
        return False
    count_again(db, statement, producer)
    if statement.status == "nothing_due":
        return False
    return send_statement(db, statement, producer)


class SummaryLetter(NamedTuple):
    address: str
    subject: str
    body: str
    test: bool
    # Who the email opens with.
    business: str


def _days_to_report(statement: Any) -> date:
    """The last day to report, when the summary leaves now."""
    today = as_utc(utc_now()).astimezone(ISRAEL_TZ).date()
    prices = pricing.PRICE_LISTS[statement.price_list_version]
    return today + timedelta(days=prices.dispute_days)


def letter_to(
    statement: Any,
    business: str,
    address: str,
    *,
    leaving: bool = False,
    test: bool = False,
) -> SummaryLetter:
    subject, body = build_summary_email(
        business, statement, _days_to_report(statement), leaving=leaving
    )
    return SummaryLetter(address, subject, body, test, business)


def write_letter(
    db: Session, statement: Any, producer: Any, *, leaving: bool = False
) -> SummaryLetter | None:
    """The email of one draft, or None when it may not leave: there is nobody
    to send it to, or nobody would tell us that it came back."""
    owner = verified_owner(db, producer.id)
    if owner is None or not billing_mail.bounces_are_reported():
        logger.error("[BILLING-MONTH] no owner email for a summary, or no bounces")
        return None
    return letter_to(
        statement,
        str(producer.name),
        str(owner.email),
        leaving=leaving,
        test=bool(owner.is_test or producer.is_test),
    )


def told(statement: Any) -> None:
    """The summary's email left just now, in this thread: its days begin."""
    statement.status = "sent"
    statement.sent_at = utc_now()
    statement.dispute_until = _days_to_report(statement)
    billing_mail.left(statement)


def send_statement(db: Session, statement: Any, producer: Any) -> bool:
    """Email one draft to the owner. Only an email that left starts its days."""
    letter = write_letter(db, statement, producer)
    if letter is None:
        return False
    outcome = send_email_result(
        letter.address,
        letter.subject,
        letter.body,
        kind=KIND_SUMMARY,
        test_cause=letter.test,
    )
    if outcome != "sent":
        logger.error("[BILLING-MONTH] not sent: %s", outcome)
        return False
    told(statement)
    return True


def send_summaries(db: Session) -> int:
    """Email every summary that has not left yet, one transaction each."""
    ids = [
        i
        for (i,) in db.query(BillingStatement.id)
        .filter(
            BillingStatement.status == "draft",
            BillingStatement.producer_id.isnot(None),
        )
        .order_by(BillingStatement.month)
    ]
    sent = 0
    for statement_id in ids:
        try:
            sent += _send_statement(db, statement_id)
            db.commit()
        except Exception as exc:  # noqa: BLE001 — isolate one business
            db.rollback()
            capture_background_exception(exc, task="billing_month.send")
    return sent


# ---------- after the days to report ----------


def _cancelled_since(db: Session, statement: Any, producer: Any) -> int:
    """What bookings cancelled, or refunded, since the summary left take off
    and nothing took off yet: 0 or less. Only ever lowers: what the business
    was told is the most it can owe. An admin's own lowering is on top."""
    counted_in = int(
        db.query(func.coalesce(func.sum(BillingAdjustment.amount_agorot), 0))
        .filter(
            BillingAdjustment.statement_id == statement.id,
            BillingAdjustment.status == "accepted",
            or_(
                BillingAdjustment.kind.in_(("dispute", "refund")),
                # An objection to one booking voided it (take_off_booking).
                BillingAdjustment.billable_event_id.isnot(None),
                BillingAdjustment.reason == CANCELLED_AFTER_SUMMARY,
            ),
        )
        .scalar()
        or 0
    )
    told: int = statement.commission_agorot + counted_in
    now_owed: int = compute(db, producer, month_of(statement)).commission_agorot
    left: int = statement.total_agorot - billing_account.given_back(db, statement)
    return max(min(now_owed - told, 0), -left)


def drop_cancelled(db: Session, statement: Any, producer: Any) -> None:
    """Bookings cancelled after the summary left come off before the charge."""
    change = _cancelled_since(db, statement, producer)
    if change == 0:
        return
    db.add(
        BillingAdjustment(
            producer_id=producer.id,
            statement_id=statement.id,
            kind="manual",
            status="accepted",
            amount_agorot=change,
            reason=CANCELLED_AFTER_SUMMARY,
            answered_at=utc_now(),
        )
    )
    statement.adjustment_agorot += change
    refresh_total(db, statement)


def credit_cancelled(db: Session, producer_id: Any = None) -> int:
    """A booking cancelled after its month was charged gives the money back:
    the closed statement keeps what it said, and the running account gets a
    credit. How many statements were credited; of one business or of all."""
    cancelled = (
        db.query(BillableEvent.id)
        .filter(
            BillableEvent.producer_id == BillingStatement.producer_id,
            BillableEvent.status == "voided",
            BillableEvent.voided_at >= BillingStatement.sent_at,
            # The ledger's month is an Israel month; a day more on each side
            # only makes a statement be looked at, never credited.
            BillableEvent.occurred_at >= BillingStatement.month - timedelta(days=1),
            BillableEvent.occurred_at
            < BillingStatement.month + timedelta(days=LONGEST_MONTH + 1),
        )
        .exists()
    )
    query = db.query(BillingStatement).filter(
        BillingStatement.status == "due", BillingStatement.producer_id.isnot(None)
    )
    if producer_id is not None:
        query = query.filter(BillingStatement.producer_id == producer_id)
    credited = 0
    for statement in query.filter(cancelled).with_for_update().all():
        try:
            with db.begin_nested():
                credited += _credit_statement(db, statement)
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="billing_month.credit")
    return credited


def _credit_statement(db: Session, statement: Any) -> bool:
    change = _cancelled_since(db, statement, db.get(Producer, statement.producer_id))
    if change == 0:
        return False
    row = BillingAdjustment(
        producer_id=statement.producer_id,
        producer_ref=statement.producer_ref,
        statement_id=statement.id,
        kind="refund",
        status="accepted",
        amount_agorot=change,
        reason=CANCELLED_AFTER_SUMMARY,
        answered_at=utc_now(),
    )
    db.add(row)
    billing_account.credit(db, row)
    refresh_total(db, statement)
    return True


def close_summaries(db: Session) -> int:
    """`sent` → `due` once its last day to report has passed and nothing it
    reported still waits for an answer."""
    waiting = (
        db.query(BillingAdjustment.id)
        .filter(
            BillingAdjustment.statement_id == BillingStatement.id,
            BillingAdjustment.status == "open",
        )
        .exists()
    )
    rows: Any = (
        db.query(BillingStatement)
        .filter(
            BillingStatement.status == "sent",
            BillingStatement.dispute_until < israel_today(),
            ~waiting,
        )
        .with_for_update(skip_locked=True)
        .all()
    )
    closed = 0
    for statement in rows:
        try:
            with db.begin_nested():
                producer: Any = statement.producer_id and db.get(
                    Producer, statement.producer_id
                )
                # None = its page was deleted; services/billing_closing.py
                # took off what was cancelled before the page went.
                if producer is not None:
                    if producer.is_test:  # flagged after its summary left
                        continue
                    drop_cancelled(db, statement, producer)
                statement.status = "due" if statement.total_agorot else "nothing_due"
                billing_account.charge(db, statement)
            closed += 1
        except Exception as exc:  # noqa: BLE001 — isolate one business
            capture_background_exception(exc, task="billing_month.close")
    db.commit()
    return closed


@heartbeat(
    "billing-month-daily",
    cron_monitor_config(BILLING_MONTH_CRON, timezone=BILLING_MONTH_TZ),
)
def run_billing_month_job() -> None:
    """Follow up on orders never marked (services/billing_unmarked_orders.py),
    then write, send and close the monthly summaries. Nothing on Shabbat or a
    festival; the next day covers it."""
    from app.database import SessionLocal
    from app.services.billing_closing import send_last_summaries
    from app.services.billing_unmarked_orders import follow_up_unmarked_orders

    if not pricing.BILLING_NOTICES_OPEN or is_rest_day(israel_today()):
        return
    db = SessionLocal()
    try:
        reminded = counted = 0
        try:
            reminded, counted = follow_up_unmarked_orders(db)
        except Exception as exc:  # noqa: BLE001 — the summaries go out regardless
            db.rollback()
            capture_background_exception(exc, task="billing_unmarked_orders")
        billing_mail.take_back_undelivered(db)  # before anything closes on it
        db.commit()
        written = write_statements(db)
        sent = send_summaries(db) + send_last_summaries(db)
        closed = close_summaries(db)
        credited = credit_cancelled(db)
        db.commit()
        asked = billing_payments.open_requests(db)
        billing_provider.close_old_links(db)
        billed = billing_bills.send_bills(db)
        reminded_bills = billing_bills.send_reminders(db)
        logger.info(
            "[BILLING-MONTH] unmarked=%s/%s written=%s sent=%s closed=%s "
            "credited=%s asked=%s bills=%s bill_reminders=%s",
            reminded,
            counted,
            written,
            sent,
            closed,
            credited,
            asked,
            billed,
            reminded_bills,
        )
    except Exception as exc:
        db.rollback()
        capture_background_exception(exc, task="billing_month")
        logger.error("[BILLING-MONTH] run crashed", exc_info=True)
        raise  # the heartbeat records the run as failed, not as done
    finally:
        db.close()


def register_billing_month(scheduler: Any) -> None:
    """Daily at 09:20 Israel: a summary that did not leave is tried again."""
    from apscheduler.triggers.cron import CronTrigger

    scheduler.add_job(
        run_billing_month_job,
        CronTrigger.from_crontab(BILLING_MONTH_CRON, timezone=BILLING_MONTH_TZ),
        id="meh_3180_billing_month_daily",
        replace_existing=True,
        max_instances=1,
        coalesce=True,
        misfire_grace_time=50 * 60,
    )


_MONTH = Query(
    None, pattern=r"^[0-9]{4}-[0-9]{2}$", description="YYYY-MM (Israel month)"
)


def _month(text: str | None) -> Month:
    if text is None:
        return Month.current()
    try:
        return Month.parse(text)
    except ValueError:
        raise HTTPException(
            status_code=422,
            detail=api_error_detail("orders_month_invalid", "חודש לא תקין"),
        ) from None
