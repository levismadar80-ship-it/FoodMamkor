"""
Module:   group_buy_expiry
Purpose:  Close every open group buy whose deadline passed below its minimum,
          and tell each participant (MEH-3287) and the business (MEH-4467)
          that it is not going ahead.
Touches:  group_buys (status), group_buy_commits + users (read, recipients),
          Resend via group_buy_notifications.
Does NOT: touch funded groups (they reached the goal; the business closes them
          with fulfilled/cancelled, group_buys.update_group_buy_status), or
          email the business twice: a group that got the MEH-3897 refund note
          (services/prepay_refunds.py) already heard there that it closed.
Related:  startup._run_group_buy_expiry_job (the daily trigger, 06:00 UTC) ·
          public_group_buys_query (MEH-2540 already hides these) ·
          group_buy_delist.cancel_live_group_buys (same lock + recipients shape).
History:  MEH-3287 (creation) · MEH-3897 (refund note to the business) ·
          MEH-4416 (freeze_tier_prices: a funded tiered group's final price) ·
          MEH-4467 (the business hears that its group closed).
"""

from __future__ import annotations

import logging
from datetime import datetime

from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.models.models import GroupBuy, GroupBuyCommit, Producer, User
from app.services import group_buy_capacity as capacity
from app.services.buyer_language import CustomerEmail
from app.services.booking_cancellations import owner_emails
from app.services.group_buy_notifications import (
    BusinessNews,
    business_closed_below_goal,
    business_final_price,
    notify_participant_expired,
    notify_participant_final_price,
    send_business_news,
)
from app.services.group_buy_pricing import (
    bulk_of,
    committed_units,
    freeze_final_price,
    participant_unit_price,
)
from app.services.group_buy_state import move
from app.services.prepay_refunds import (
    Mail,
    group_buy_cancel_mails,
    group_payers,
    send_mails,
)
from app.utils.clock import utc_now
from app.utils.money import format_price
from app.sentry import one_row

logger = logging.getLogger(__name__)


def member_emails(db: Session, gb: GroupBuy) -> list[str]:
    """The address of everyone who joined, for an email sent after the commit."""
    rows = (
        db.query(User.email, User.locale)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .filter(User.email_verified.is_(True))  # MEH-4900
    )
    return [CustomerEmail(email, locale) for email, locale in rows if email]


def expire_unfunded_group_buys(db: Session, now: datetime | None = None) -> int:
    """Cancel open groups past their deadline; mail both sides; return count.

    Idempotent by construction: the status change is the stamp, so a second
    run selects nothing. Rows are locked (SKIP LOCKED) so a join or an owner's
    status change in the same instant is never overwritten; a row skipped now
    is picked up on the next run. Emails go out after the commit, from plain
    values, and one failure never stops the rest: neither
    an email nor a group that cannot be closed (`one_row`).
    """
    cutoff = now or utc_now()
    due = (
        db.query(GroupBuy)
        .filter(GroupBuy.status == "open", GroupBuy.deadline < cutoff)
        .with_for_update(skip_locked=True)
        .all()
    )
    outbox: list[tuple[str, str, str, bool, bool, str]] = []
    refunds: list[Mail] = []
    closed: list[tuple[list[str], BusinessNews, bool]] = []
    expired = 0
    for gb in due:
        with one_row(db, "group_buy_expiry", str(gb.id)):
            # MEH-3897: a group that was funded and fell back may hold payments.
            refund = group_buy_cancel_mails(db, gb, "expired")
            payers = group_payers(db, gb)
            producer = db.get(Producer, gb.producer_id)
            name = str(producer.name) if producer else ""
            test_cause = bool(producer and producer.is_test)  # MEH-2952
            mails = [
                (
                    email,
                    str(gb.title),
                    name,
                    test_cause,
                    email in payers,
                    str(gb.producer_id),
                )
                for email in member_emails(db, gb)
            ]
            own_news: list[tuple[list[str], BusinessNews, bool]] = []
            if producer and not refund:  # the refund note opens with the same news
                closing = business_closed_below_goal(
                    str(gb.title or ""),
                    capacity.all_people(gb, len(gb.commits)),  # MEH-4802
                    int(gb.min_participants),
                    outside=capacity.outside(gb)[0],
                )
                own_news.append((owner_emails(db, producer), closing, test_cause))
            move(gb, "cancelled")
            db.flush()
            refunds += refund
            outbox += mails
            closed += own_news
            expired += 1
    db.commit()
    for email, title, name, test_cause, paid, producer_id in outbox:
        try:
            notify_participant_expired(
                email,
                title,
                name,
                test_cause=test_cause,
                may_have_paid=paid,
                producer_id=producer_id,
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception("[group-buy] expiry email to a participant failed")
    send_mails(refunds)
    for emails, news, test_cause in closed:
        send_business_news(emails, news, test_cause=test_cause)
    if expired:
        logger.info("[group-buy] expired %d unfunded group buy(s)", expired)
    return expired


def freeze_tier_prices(db: Session, now: datetime | None = None) -> int:
    """slk item 2 (MEH-4416): stamp the final price of every funded group with
    tiers (or a big-buyer price, MEH-4439) whose deadline passed, and mail
    each participant her own price.

    The stamp is the only marker (`final_price_per_unit IS NULL` selects), so a
    second run selects nothing; a run that crashes before its commit is redone
    next time (one that crashes after it loses only the emails). A group
    marked fulfilled first was frozen then (billing_ledger). Rows are
    locked with SKIP LOCKED, like expire_unfunded_group_buys. Joins and leaves
    are closed after the deadline (group_buys.commit / cancel_commit), so the
    units read here are final. Emails go out after the commit.
    """
    cutoff = now or utc_now()
    due = (
        db.query(GroupBuy)
        .filter(
            GroupBuy.status == "funded",
            GroupBuy.deadline < cutoff,
            GroupBuy.final_price_per_unit.is_(None),
            # MEH-4439: a big-buyer price is priced at close like tiers.
            or_(GroupBuy.price_tiers.isnot(None), GroupBuy.bulk_min_units.isnot(None)),
        )
        .with_for_update(skip_locked=True)
        .all()
    )
    outbox: list[tuple[CustomerEmail, str, str, str, str, str, bool]] = []
    to_business: list[tuple[list[str], BusinessNews, bool]] = []  # MEH-4467
    stamped = 0
    for gb in due:
        with one_row(db, "group_buy_final_price", str(gb.id)):
            units = committed_units(gb.commits)
            price = freeze_final_price(gb, units)
            if price is None:  # a JSON null / empty / all-malformed tiers list
                continue
            producer = db.get(Producer, gb.producer_id)
            name = str(producer.name) if producer else ""
            test_cause = bool(producer and producer.is_test)
            group = format_price(gb.price_per_unit_group)  # type: ignore[arg-type]
            # MEH-4439: each participant is told her own price (a big buyer pays
            # the bulk price), so the mail never states more than she owes.
            rows = (
                db.query(User.email, User.locale, GroupBuyCommit.quantity)
                .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
                .filter(GroupBuyCommit.group_buy_id == gb.id)
                .filter(User.email_verified.is_(True))  # MEH-4900
                .all()
            )
            members = {(CustomerEmail(e, at), q or 1) for e, at, q in rows if e}
            mails = []
            for email, quantity in sorted(members):
                own = format_price(participant_unit_price(gb, units, quantity))
                mails.append(
                    (email, str(gb.title), name, str(gb.id), own, group, test_cause)
                )
            told: list[tuple[list[str], BusinessNews, bool]] = []
            if producer:
                bulk = bulk_of(gb)
                big = participant_unit_price(gb, units, bulk[0]) if bulk else price
                shown = (
                    any(int(c.quantity or 1) >= bulk[0] for c in gb.commits)
                    if bulk
                    else False
                )
                own_price = business_final_price(
                    str(gb.title or ""),
                    units + capacity.outside(gb)[1],
                    format_price(price),
                    (bulk[0], format_price(big))
                    if bulk and shown and big != price
                    else None,
                    str(gb.id),
                )
                told.append((owner_emails(db, producer), own_price, test_cause))
            db.flush()  # a price that was not saved is told to nobody
            outbox += mails
            to_business += told
            stamped += 1
    db.commit()
    for email, title, name, gb_id, final, group, test_cause in outbox:
        try:
            notify_participant_final_price(
                email, title, name, gb_id, final, group, test_cause=test_cause
            )
        except Exception:  # noqa: BLE001 — one failure must not stop the rest
            logger.exception("[group-buy] final-price email to a participant failed")
    for emails, news, test_cause in to_business:
        send_business_news(emails, news, test_cause=test_cause)
    if stamped:
        logger.info("[group-buy] froze the final price of %d group buy(s)", stamped)
    return stamped
