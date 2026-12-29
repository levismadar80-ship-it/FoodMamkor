# guard-ok: new module; its [tool.mypy].files line waits for Sapir (backend/pyproject.toml is edit-denied in threads)
"""
Module:   blocked_customer_orders
Purpose:  What an account that an admin blocks still has open as a customer:
          product orders, surprise bags, group buys, and sign-ups to events and
          workshops. Counts them for the block dialog, and cancels them when
          the admin ticked it. One email to the customer lists all of it; each
          business hears of its own.
Touches:  product_orders, rescue_orders and rescue_offers, group_buy_commits,
          registrations, billable_events; emails through the outbox and
          background tasks. Does not commit: admin_user_writes owns the
          transaction.
Does NOT: run on a block by itself. A block can be lifted and a cancel cannot
          be undone, so the admin chooses (Sapir 26/12/2026). Weekly repeats
          stop with every block (product_order_repeat). Does not erase the
          person, as the account's deletion does (user_deletion).
          Anything already over (pickup, hour or date passed) stays as it is:
          it may have been handed over, and the business was billed for it.
Related:  app/services/admin_user_writes.py (the caller) ·
          app/services/user_deletion.py (the same cancels, for a deleted account)
History:  MEH-4467 (creation)
"""

from collections import defaultdict
from dataclasses import dataclass, field, replace
from datetime import timedelta
from types import ModuleType
from typing import Any

from fastapi import BackgroundTasks
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models import Producer, Registration, User
from app.models.models import GroupBuy, GroupBuyCommit, RescueOffer, RescueOrder
from app.models.product_orders import PRODUCT_ORDER_OPEN_STATUSES, ProductOrder
from app.services import billing_ledger
from app.services import group_buy_capacity as capacity
from app.services.billing_unmarked_orders import GROUP_DAYS_TO_HAND_OVER
from app.services.booking_cancellations import _host_name_for, owner_emails
from app.services.buyer_language import notice_day, notice_words, user_language
from app.services.email_layout import text_to_html
from app.services.email_outbox import enqueue_email
from app.services.group_buy_delist import withdraw_user_commits
from app.services.prepay_refunds import group_buy_leave_mails, queue_mails
from app.services.product_order_buyer_scope import own_orders_clause
from app.services.product_order_copy import _no_links  # a name the buyer typed
from app.services.product_order_facts import _local  # one Israel-clock owner
from app.services.product_order_paid import CUSTOMER_BLOCKED_NOTE
from app.services.product_order_repeat import active_repeats_query
from app.services.product_order_state import SYSTEM, apply_transition
from app.services.registration_cancel import (
    cancel_signup,
    signup_day,
    signup_item,
    signup_upcoming,
)
from app.services.registration_emails import (
    _one_line,
    send_owner_cancellation,
    send_waitlist_offer,
)
from app.services.registrations import lock_item
from app.services.signup_race import canonical_email
from app.services.user_deletion import release_reserved_bags
from app.utils.clock import utc_now

BUSINESS_SUBJECT_ONE = "{business}: הזמנה של {customer} בוטלה"
BUSINESS_SUBJECT_MANY = "{business}: הזמנות של {customer} בוטלו"
BUSINESS_BODY = (
    "שלום,\n\n"
    "צוות מהמקור ביטל {what} של {customer}:\n"
    "{lines}\n\n"
    "הלקוח קיבל מייל על הביטול, ואין צורך להכין את מה שבוטל.\n"
    "אם כבר קיבלתם תשלום, צריך להחזיר אותו באותה דרך שבה שולם.\n\n"
    "צוות מהמקור"
)


@dataclass
class _Cancelled:
    """What was cancelled, gathered for the two kinds of email."""

    words: ModuleType  # the customer's language; a business reads Hebrew
    count: int = 0
    customer: list[str] = field(default_factory=list)
    # producer id -> its lines; only what no other email tells the business
    business: dict[Any, list[str]] = field(default_factory=lambda: defaultdict(list))


def _open_orders_query(db: Session, user: User) -> Any:
    return db.query(ProductOrder).filter(
        own_orders_clause(user),
        ProductOrder.status.in_(PRODUCT_ORDER_OPEN_STATUSES),
        # MEH-4035: a late order can end after its slot. GREATEST skips a NULL,
        # and a day order whose agreed hour passed still counts until its day ends.
        func.greatest(ProductOrder.handover_end, ProductOrder.slot_end) > utc_now(),
    )


def _bags_query(db: Session, user: User) -> Any:
    return (
        db.query(RescueOrder)
        .join(RescueOffer, RescueOffer.id == RescueOrder.offer_id)
        .filter(
            RescueOrder.user_id == user.id,
            RescueOrder.status == "reserved",
            RescueOffer.pickup_end > utc_now(),
        )
    )


def _commits_query(db: Session, user: User) -> Any:
    now = utc_now()
    return (
        db.query(GroupBuyCommit)
        .join(GroupBuy, GroupBuy.id == GroupBuyCommit.group_buy_id)
        .filter(
            GroupBuyCommit.user_id == user.id,
            GroupBuy.status.in_(("open", "funded")),
            # With no pickup time, over once the business had its days to hand it
            # over: from then on the join may have been billed (MEH-3180).
            or_(
                GroupBuy.pickup_ends_at > now,
                and_(
                    GroupBuy.pickup_ends_at.is_(None),
                    GroupBuy.deadline > now - timedelta(days=GROUP_DAYS_TO_HAND_OVER),
                ),
            ),
        )
    )


def _signups(db: Session, user: User, *, lock: bool = False) -> list[Registration]:
    """A sign-up has no account, only the email that was typed, so it counts as
    hers only when she proved that the address is hers."""
    email = canonical_email(str(user.email or ""))
    if not email or not user.email_verified:
        return []
    query = db.query(Registration).filter(
        func.lower(Registration.email) == email,
        Registration.status.in_(("registered", "waitlisted")),
    )
    query = query.order_by(Registration.id)
    if lock:
        query = query.populate_existing().with_for_update()
    return [r for r in query if signup_upcoming(r, signup_item(r))]


def count_open(db: Session, user: User) -> int:
    """How many the tick in the block dialog would cancel. Reads only."""
    return (
        int(_open_orders_query(db, user).count())
        + int(_bags_query(db, user).count())
        + int(_commits_query(db, user).count())
        + len(_signups(db, user))
    )


def count_repeats(db: Session, user: User) -> int:
    return int(active_repeats_query(db, user.id).count())


def _cancel_orders(db: Session, user: User, done: _Cancelled) -> None:
    # In one fixed order, as product_order_privacy: each may lock its
    # business's monthly summary (MEH-3180).
    orders = (
        _open_orders_query(db, user)
        .order_by(ProductOrder.producer_id, ProductOrder.slot_end, ProductOrder.id)
        .with_for_update(of=ProductOrder)
        .all()
    )
    for order in orders:
        apply_transition(db, order, "cancelled", SYSTEM, CUSTOMER_BLOCKED_NOTE)
        billing_ledger.take_back(db, "product_order", order.id)
        name = _producer_name(db, order.producer_id)
        day = notice_day(done.words, _local(order.slot_start).date())
        done.customer.append(done.words.BLOCKED_ORDER.format(business=name, day=day))
        done.count += 1


def _producer_name(db: Session, producer_id: Any) -> str:
    producer = db.get(Producer, producer_id)
    return _one_line(str(producer.name)) if producer is not None else ""


def _cancel_bags(
    db: Session, user: User, background_tasks: BackgroundTasks, done: _Cancelled
) -> None:
    released = release_reserved_bags(db, user, background_tasks, upcoming_only=True)
    for offer, order, told in released:
        producer = offer.location.producer
        done.customer.append(
            done.words.BLOCKED_BAG.format(business=_one_line(producer.name))
        )
        done.count += 1
        if not told:
            done.business[producer.id].append(
                f"• שריון של סל הפתעה, קוד איסוף {order.pickup_code}"
            )


def _leave_group_buys(
    db: Session, user: User, background_tasks: BackgroundTasks, done: _Cancelled
) -> None:
    ids = [c.group_buy_id for c in _commits_query(db, user)]
    # The group first, as group_buys.cancel_commit locks it.
    groups = (
        db.query(GroupBuy)
        .filter(GroupBuy.id.in_(ids))
        .order_by(GroupBuy.id)
        .populate_existing()
        .with_for_update()
        .all()
    )
    commits = _commits_query(db, user).order_by(GroupBuyCommit.id).all()
    for commit in commits:
        gb = commit.group_buy
        mails = group_buy_leave_mails(db, gb, commit, late=gb.deadline < utc_now())
        queue_mails(background_tasks, mails)
        title = _one_line(gb.title)
        name = _producer_name(db, gb.producer_id)
        done.customer.append(
            done.words.BLOCKED_GROUP.format(title=title, business=name)
        )
        done.count += 1
        if not mails:
            done.business[gb.producer_id].append(f"• הצטרפות לקבוצה «{title}»")
    # Below its goal a funded group opens again, and those who stay are told.
    withdraw_user_commits(db, user, background_tasks)
    for commit in commits:
        db.delete(commit)
    db.flush()
    for gb in groups:
        db.refresh(gb, ["commits"])
        capacity.offer_freed_place(db, gb, background_tasks)


def _cancel_signups(
    db: Session, user: User, background_tasks: BackgroundTasks, done: _Cancelled
) -> None:
    # The items first, in one fixed order, then the sign-ups: every other edit,
    # cancel and delete locks them that way round (registrations.lock_item).
    items = {i.id: i for i in map(signup_item, _signups(db, user))}
    for item_id in sorted(items):
        lock_item(db, items[item_id])
    for reg in _signups(db, user, lock=True):
        item = signup_item(reg)
        # A workshop that repeats has no one date to name.
        recurring = getattr(item, "is_recurring", False) and not reg.session_date
        day = "" if recurring else f", {notice_day(done.words, signup_day(reg, item))}"
        host = _one_line(_host_name_for(item))
        by = done.words.BLOCKED_SIGNUP_BY.format(host=host) if host else ""
        done.customer.append(
            done.words.BLOCKED_SIGNUP.format(
                title=_one_line(item.title), by=by, day=day
            )
        )
        done.count += 1
        mails = cancel_signup(db, reg)
        for to, message, url, test_offer in mails.offers:
            background_tasks.add_task(
                send_waitlist_offer, to, message, url, test_cause=test_offer
            )
        if mails.owner is not None:
            owner, message, test_cause = mails.owner
            background_tasks.add_task(
                send_owner_cancellation,
                owner,
                replace(message, refund_note=True),
                test_cause=test_cause,
            )


def customer_mail(locale: str, count: int, lines: list[str]) -> tuple[str, str]:
    """(subject, body) of the one email that lists everything cancelled."""
    words = notice_words(locale)
    one = count == 1
    return (
        str(words.BLOCKED_SUBJECT_ONE if one else words.BLOCKED_SUBJECT_MANY),
        str(
            words.BLOCKED_BODY.format(
                what=words.BLOCKED_ONE if one else words.BLOCKED_MANY,
                lines="\n".join(lines),
            )
        ),
    )


def _mail_cancelled(db: Session, user: User, done: _Cancelled) -> None:
    if user.email:
        locale = user_language(user)
        to_customer, body = customer_mail(locale, done.count, done.customer)
        enqueue_email(
            db,
            "blocked_orders_customer",
            str(user.email),
            to_customer,
            body,
            html=text_to_html(to_customer, body, lang=locale),
            test_cause=bool(user.is_test),
        )
    customer = _no_links(str(user.name or "")) or "לקוח"
    for producer_id, lines in done.business.items():
        producer = db.get(Producer, producer_id)
        if producer is None:
            continue
        one = len(lines) == 1
        subject = BUSINESS_SUBJECT_ONE if one else BUSINESS_SUBJECT_MANY
        for to in owner_emails(db, producer):
            enqueue_email(
                db,
                "blocked_orders_business",
                to,
                subject.format(
                    business=_one_line(str(producer.name)), customer=customer
                ),
                BUSINESS_BODY.format(
                    what="הזמנה" if one else "הזמנות",
                    customer=customer,
                    lines="\n".join(lines),
                ),
                test_cause=bool(producer.is_test or user.is_test),
            )


def cancel_open(db: Session, user: User, background_tasks: BackgroundTasks) -> int:
    """Cancel everything count_open counts; returns how many."""
    db.flush()  # the block and a hidden business come first in this transaction
    done = _Cancelled(notice_words(user_language(user)))
    _cancel_orders(db, user, done)
    _cancel_bags(db, user, background_tasks, done)
    _leave_group_buys(db, user, background_tasks, done)
    _cancel_signups(db, user, background_tasks, done)
    if done.count:
        _mail_cancelled(db, user, done)
    return done.count
