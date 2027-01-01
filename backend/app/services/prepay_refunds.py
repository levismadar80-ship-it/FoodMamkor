"""
Module:   prepay_refunds
Purpose:  When money may have been paid ahead through the business's own link
          (MEH-3895) and the thing it paid for is gone, the business is told
          what to return: a group-buy member left (or deleted her account),
          a member lowered her quantity, a group buy was cancelled
          (by the business, the admin, the delist of the business, or the
          daily close of a group that had been funded and fell back), or the
          business cancelled a bag.
Touches:  Resend via send_email (background tasks / after the commit) — read
          only on users, group_buy_commits and rescue_orders.
Does NOT: move money or know whether anyone paid: the link does not tell us,
          so every line says «אם … כבר התקבל». A single buyer's cancel of a bag
          is rescue_business_emails.send_business_refund_email.
Related:  app/schemas/payment_link.py::prepay_link (when a link counts) ·
          routers/group_buys.py::cancel_commit, ::update_group_buy_status ·
          services/group_buy_expiry.py · routers/rescue.py::cancel_offer
          routers/group_buy_capacity.py::update_commit · services/user_deletion.py
History:  MEH-3897 (creation) · MEH-4467 (a lower quantity, a deleted account)
"""

from __future__ import annotations

import functools
import logging
from datetime import datetime
from typing import Any, Callable, TypeVar

from fastapi import BackgroundTasks
from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.config import settings
from app.market import MARKET
from app.services.group_buy_pricing import (
    committed_units,
    participant_unit_price,
    priced_at_close,
)
from app.sentry import capture_background_exception
from app.models.models import (
    GroupBuy,
    GroupBuyCommit,
    Producer,
    RescueOffer,
    RescueOrder,
    User,
)
from app.services.booking_cancellations import owner_emails
from app.services.email import send_email
from app.services.prepay_copy import CUSTOMER_CANCEL_DEPOSIT, CUSTOMER_CANCEL_MAYBE
from app.schemas.payment_link import refund_timing
from app.utils.clock import utc_now
from app.utils.money import agorot_from_shekels, shekels_text
from app.constants import GROUP_BUY_LIVE_STATUSES

logger = logging.getLogger(__name__)

Mail = tuple[str, str, str, bool]  # to, subject, body, test_cause


_F = TypeVar("_F", bound=Callable[..., list[Any]])


def _fail_open(fn: _F) -> _F:
    """A refund note must never turn a done leave or cancel into a 500."""

    @functools.wraps(fn)
    def wrapper(db: Session, *args: Any, **kwargs: Any) -> list[Any]:
        try:
            # A savepoint: a failed read must not leave the caller's
            # transaction aborted, or its own commit would 500 after all.
            with db.begin_nested():
                return fn(db, *args, **kwargs)
        except Exception as exc:  # noqa: BLE001 — fail-open, as every other email
            capture_background_exception(exc, task="prepay_refund_email")
            logger.exception("[prepay] refund note not built")
            return []

    return wrapper  # type: ignore[return-value]


# --- the refund notes ----------------------------------------------------------


Item = tuple[str | None, int, bool]  # pickup code or None, agorot, deposit


def _refund_body(
    intro: str, items: list[Item], path: str, by_customer: bool = False
) -> str:
    """A deposit's size is the business's, not ours, so a deposit line names
    the code only (the MEH-3895 rule). Each item carries its own terms
    (MEH-3897: stored on the reservation), so one note can hold both. When the
    customer cancelled, the business's own cancellation terms decide."""
    all_deposit = all(dep for _c, _a, dep in items)
    if by_customer:
        ask = CUSTOMER_CANCEL_DEPOSIT if all_deposit else CUSTOMER_CANCEL_MAYBE
    elif all_deposit:
        ask = "אם המקדמה כבר התקבלה, צריך להחזיר אותה באותה דרך שבה שולמה."
    else:
        ask = "אם התשלום מראש כבר התקבל, צריך להחזיר אותו באותה דרך שבה שולם."
    lines = []
    for code, agorot, dep in items:
        who = f"קוד {code}" if code else "הצטרפות בלי קוד איסוף"
        if all_deposit:
            lines.append(f"• {who}")
        else:
            paid = (
                "מקדמה" if dep else f"{shekels_text(agorot)} {MARKET.currency_symbol}"
            )
            lines.append(f"• {who}: {paid}")
    return (
        "שלום,\n\n"
        f"{intro}\n{ask}\n\n"
        + "\n".join(lines)
        + f"\n\nאפשר לראות הכל בלוח הבקרה:\n{settings.frontend_url}{path}\n\n"
        "צוות מהמקור"
    )


def _timing(row: Any, producer: Producer | None) -> str | None:
    """The row's own stored terms; a row from before the column reads the
    business's settings (payment_link.refund_timing)."""
    return refund_timing(row.prepay_timing, producer.payment_info if producer else None)


def bag_may_have_paid(order: RescueOrder, producer: Producer) -> bool:
    """Could this buyer have paid for the bag ahead?"""
    return order.paid_at is not None or _timing(order, producer) is not None


@_fail_open
def group_payers(db: Session, gb: GroupBuy) -> list[str]:
    """The emails of the members who may have paid ahead: their cancel email
    says whom to ask. Read before the status write, as the business's note."""
    ids = [c.user_id for c in gb.commits if member_may_have_paid(gb, c)]
    return _emails(db, ids)


@_fail_open
def bag_payers(db: Session, offer: RescueOffer, buyer_ids: set[Any]) -> list[str]:
    """The same for a bag the business just cancelled (after the commit)."""
    producer = offer.location.producer if offer.location else None
    if producer is None:
        return []
    orders = _taken_by_business(db, offer, buyer_ids)
    return _emails(db, [o.user_id for o in orders if bag_may_have_paid(o, producer)])


def _emails(db: Session, user_ids: list[Any]) -> list[str]:
    if not user_ids:
        return []
    return [e for (e,) in db.query(User.email).filter(User.id.in_(user_ids)) if e]


def _taken_by_business(
    db: Session, offer: RescueOffer, buyer_ids: set[Any]
) -> list[Any]:
    """The reservations cancel_whole_offer cancelled: the offer's cancelled
    orders stamped at its one `now` (an earlier buyer's own cancel has an
    earlier stamp, and was told about already). No buyer ids = it cancelled
    none, so the newest stamp would be a buyer's own."""
    if not buyer_ids:
        return []
    cancelled = (
        RescueOrder.offer_id == offer.id,
        RescueOrder.status == "cancelled",
    )
    last: datetime | None = (
        db.query(func.max(RescueOrder.cancelled_at)).filter(*cancelled).scalar()
    )
    if last is None:
        return []
    return (
        db.query(RescueOrder)
        .filter(
            *cancelled,
            RescueOrder.cancelled_at == last,
            RescueOrder.user_id.in_(buyer_ids),
        )
        .order_by(RescueOrder.pickup_code)
        .all()
    )


def member_may_have_paid(gb: GroupBuy, commit: GroupBuyCommit) -> bool:
    """Could this member have paid ahead? The same two tests that decide
    whether the business is told to return money (never that she did pay)."""
    return _gb_could_be_paid(gb) and _timing(commit, gb.producer) is not None


def _mails(db: Session, producer: Producer, subject: str, body: str) -> list[Mail]:
    test_cause = bool(producer.is_test)  # MEH-2952
    return [(to, subject, body, test_cause) for to in owner_emails(db, producer)]


def send_mails(mails: list[Mail]) -> None:
    """Background task / after-commit sender. One failure never stops the rest."""
    for to, subject, body, test_cause in mails:
        try:
            send_email(to, subject, body, test_cause=test_cause, kind="prepay_refund")
        except Exception:  # noqa: BLE001 — send_email is fail-open; belt and braces
            logger.exception("[prepay] refund email failed")


def _gb_agorot(gb: GroupBuy, c: GroupBuyCommit, group_units: int) -> int:
    # slk item 2: the unit price comes from group_buy_pricing (frozen price,
    # else tiers); a group without tiers reads price_per_unit_group as before.
    # MEH-4439: her own price (the big-buyer price when her order reached it).
    return agorot_from_shekels(
        participant_unit_price(gb, group_units, int(c.quantity or 1))
    ) * int(c.quantity or 1)


def _gb_could_be_paid(gb: GroupBuy) -> bool:
    """The buyer is shown the link only once the group is funded
    (MEH-3895). `funded_notified_at` is one-way (MEH-1651), so a group that
    was funded and fell back still counts: someone may have paid then.
    MEH-4416: with price tiers the link shows only once the price is frozen
    (group_buy_pricing.payment_open), so before that nobody can have paid."""
    if priced_at_close(gb) and gb.final_price_per_unit is None:
        return False
    return gb.producer is not None and (
        gb.funded_notified_at is not None or gb.status == "funded"
    )


def _gb_items(gb: GroupBuy, commits: list[GroupBuyCommit]) -> list[Item]:
    items: list[Item] = []
    group_units = committed_units(gb.commits or commits)
    for c in commits:
        t = _timing(c, gb.producer)
        if t is not None:
            agorot = _gb_agorot(gb, c, group_units)
            items.append((c.pickup_code, agorot, t == "deposit"))  # type: ignore[arg-type]
    return items


GB_PATH = "/producer/dashboard/group-buys"

# MEH-4467: what is returned once the free cancel is over, or when only part
# of it is owed, is the business's own terms and the law, not ours to say.
BY_YOUR_TERMS = "ההחזר הוא באחריותכם, לפי תנאי הביטול שלכם ולפי החוק."


def _late_leave_body(title: str, code: str, item: Item) -> str:
    _code, agorot, deposit = item
    paid = (
        "אם המקדמה כבר התקבלה"
        if deposit
        else f"אם התשלום מראש כבר התקבל ({shekels_text(agorot)} {MARKET.currency_symbol})"
    )
    return (
        "שלום,\n\n"
        f'הצטרפות לקבוצה "{title}" בוטלה עכשיו, אחרי המועד האחרון{code}.\n'
        f"{paid}, {BY_YOUR_TERMS}\n\n"
        f"אפשר לראות הכל בלוח הבקרה:\n{settings.frontend_url}{GB_PATH}\n\n"
        "צוות מהמקור"
    )


@_fail_open
def group_buy_leave_mails(
    db: Session, gb: GroupBuy, commit: GroupBuyCommit, late: bool = False
) -> list[Mail]:
    """Read BEFORE the commit row is deleted. `late`: after the deadline, when
    a buyer can no longer leave on her own (only her account's deletion can)."""
    items = _gb_items(gb, [commit]) if _gb_could_be_paid(gb) else []
    if not items:
        return []
    title = " ".join(str(gb.title or "").split())
    code = f" (קוד האיסוף {commit.pickup_code})" if commit.pickup_code else ""
    body = (
        _late_leave_body(title, code, items[0])
        if late
        else _refund_body(
            f'הצטרפות לקבוצה "{title}" בוטלה עכשיו{code}.',
            items,
            GB_PATH,
            by_customer=True,
        )
    )
    return _mails(db, gb.producer, f'בוטלה הצטרפות לקבוצה "{title}"', body)


@_fail_open
def user_leaving_mails(db: Session, user_id: Any) -> list[Mail]:
    """MEH-4467: an account that is deleted leaves its live group buys, and
    each business hears what a leave tells it. Read BEFORE the user row goes:
    the commits cascade away with it. Closed groups are a record, and once the
    pickup is over there is nothing left to return."""
    now = utc_now()
    commits = (
        db.query(GroupBuyCommit)
        .join(GroupBuy, GroupBuy.id == GroupBuyCommit.group_buy_id)
        .filter(
            GroupBuyCommit.user_id == user_id,
            GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
            or_(GroupBuy.pickup_ends_at.is_(None), GroupBuy.pickup_ends_at > now),
        )
        .order_by(GroupBuyCommit.id)
        .all()
    )
    return [
        m
        for c in commits
        for m in group_buy_leave_mails(
            db, c.group_buy, c, late=c.group_buy.deadline < now
        )
    ]


@_fail_open
def group_buy_lowered_mails(
    db: Session, gb: GroupBuy, commit: GroupBuyCommit, before: int
) -> list[Mail]:
    """MEH-4467: she stays in the group with fewer units, so what may be owed
    is the difference and not the payment (_refund_body says the payment).
    Called after the new quantity is on the row. Nothing when her total did
    not go down: below the big-buyer minimum fewer units can cost more."""
    timing = _timing(commit, gb.producer) if _gb_could_be_paid(gb) else None
    if timing is None:
        return []
    now = int(commit.quantity or 1)
    # A group that could be paid has a frozen or a flat price, so its total
    # units no longer move it; only her own quantity does (big-buyer price).
    units = committed_units(gb.commits)
    was = participant_unit_price(gb, units, before) * before
    owed = was - participant_unit_price(gb, units, now) * now
    if owed <= 0:
        return []
    title = " ".join(str(gb.title or "").split())
    code = f" (קוד האיסוף {commit.pickup_code})" if commit.pickup_code else ""
    # A deposit's size is the business's, not ours: no amount (MEH-3895).
    ask = (
        "אם המקדמה כבר התקבלה, ייתכן שצריך להחזיר חלק ממנה."
        if timing == "deposit"
        else f"אם התשלום מראש על {before} כבר התקבל, ההפרש הוא {shekels_text(agorot_from_shekels(owed))} {MARKET.currency_symbol}."
    )
    body = (
        "שלום,\n\n"
        f'הכמות בהצטרפות אחת לקבוצה "{title}"{code} ירדה מ-{before} ל-{now}.\n'
        f"{ask} {BY_YOUR_TERMS}\n\n"
        f"אפשר לראות הכל בלוח הבקרה:\n{settings.frontend_url}{GB_PATH}\n\n"
        "צוות מהמקור"
    )
    return _mails(db, gb.producer, f'הכמות ירדה בהצטרפות לקבוצה "{title}"', body)


GB_CANCEL_INTRO = {
    "owner": 'ביטלתם את הקבוצה "{title}".',
    "admin": 'הקבוצה "{title}" בוטלה.',
    "expired": 'הקבוצה "{title}" נסגרה בלי להגיע למינימום.',
    "delisted": 'בית העסק כבר לא מופיע במהמקור, ולכן הקבוצה "{title}" בוטלה.',
}


@_fail_open
def group_buy_cancel_mails(db: Session, gb: GroupBuy, why: str) -> list[Mail]:
    """Read BEFORE the status write's commit (the commits stay either way)."""
    if not _gb_could_be_paid(gb):
        return []
    commits = sorted(gb.commits, key=lambda c: (c.pickup_code or "", str(c.id)))
    items = _gb_items(gb, commits)
    if not items:
        return []
    title = " ".join(str(gb.title or "").split())
    body = _refund_body(
        GB_CANCEL_INTRO[why].format(title=title) + " אלה ההצטרפויות שבה.",
        items,
        GB_PATH,
    )
    return _mails(db, gb.producer, f'הקבוצה "{title}" בוטלה: מה להחזיר', body)


def queue_mails(background_tasks: BackgroundTasks, mails: list[Mail]) -> int:
    if mails:
        background_tasks.add_task(send_mails, mails)
    return len(mails)


BAG_CANCEL_INTRO = {
    "owner": "ביטלתם את סל ההפתעה, ואיתו בוטלו השריונים האלה, שלא סימנתם «שולם».",
    "delisted": "בית העסק כבר לא מופיע במהמקור, ולכן סל ההפתעה בוטל, ואיתו השריונים "
    "האלה, שלא סומנו «שולם».",
}


@_fail_open
def bag_business_cancel_mails(
    db: Session, offer: RescueOffer, buyer_ids: set[Any], why: str = "owner"
) -> list[Mail]:
    """After cancel_whole_offer's commit: what to return for each reservation
    it cancelled (_taken_by_business)."""
    location = offer.location
    producer = location.producer if location else None
    if producer is None:
        return []
    # A reservation marked «שולם» gets its own, certain refund email
    # (rescue_payment.queue_paid_refunds); listing it again here would tell
    # the business to return it twice.
    orders = [o for o in _taken_by_business(db, offer, buyer_ids) if o.paid_at is None]
    items: list[Item] = []
    for o in orders:
        t = _timing(o, producer)
        if t is not None:
            items.append(
                (o.pickup_code, int(offer.price_agorot) * int(o.qty), t == "deposit")
            )
    if not items:
        return []
    name = " ".join(str(producer.name or "").split())
    body = _refund_body(
        BAG_CANCEL_INTRO[why],
        items,
        "/producer/dashboard/rescue",
    )
    return _mails(db, producer, f"בוטל סל הפתעה ב{name}: מה להחזיר", body)
