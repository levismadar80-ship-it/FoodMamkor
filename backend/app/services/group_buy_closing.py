# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   group_buy_closing
Purpose:  The waiting list of a group buy that is over: whoever is on it was
          promised an email when a place frees, so she is told that none will,
          and leaves the list.
Touches:  deletes group_buy_waitlist rows; queues or sends email.
Does NOT: close a group (group_buy_state.move) or offer a place
          (group_buy_capacity.offer_freed_place).
Related:  group_buy_writes.py (the business closes it) · group_buy_delist.py
          (the business leaves the site) · startup.py (the deadline, daily)
History:  MEH-4467 (creation)
"""

from datetime import datetime, timedelta
from functools import partial

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.models import GroupBuy, GroupBuyWaitlist, User
from app.sentry import one_row
from app.services.buyer_language import CustomerEmail
from app.services.group_buy_notifications import send_group_list_closed
from app.utils.clock import utc_now

# The daily job looks this far back, so a day it did not run is made up for,
# and a list that closed long ago is not mailed out of the blue.
LOOK_BACK = timedelta(days=2)


def _empty_list(db: Session, gb: GroupBuy) -> partial[None] | None:
    """The email to send after the commit. Leaving the list is the stamp: a
    second call finds nobody."""
    on_it = db.query(GroupBuyWaitlist).filter(GroupBuyWaitlist.group_buy_id == gb.id)
    rows = (
        db.query(User.email, User.locale)
        .filter(User.id.in_(on_it.with_entities(GroupBuyWaitlist.user_id)))
        .filter(User.email_verified.is_(True), User.is_blocked.isnot(True))
    )
    emails: list[str] = [CustomerEmail(e, locale) for e, locale in rows if e]
    on_it.delete(synchronize_session=False)
    if not emails:
        return None
    return partial(
        send_group_list_closed,
        sorted(emails),
        str(gb.title or ""),
        str(gb.producer.name if gb.producer else ""),
        off=str(gb.status) == "cancelled",
        test_cause=bool(gb.producer and gb.producer.is_test),
    )


def close_group_list(
    db: Session, gb: GroupBuy, background_tasks: BackgroundTasks
) -> None:
    """After the status is written and before the caller's commit."""
    mail = _empty_list(db, gb)
    if mail:
        background_tasks.add_task(mail)


def close_lists_past_deadline(db: Session, now: datetime | None = None) -> int:
    """The daily job, after it closed the groups below their goal."""
    at = now or utc_now()
    over = (
        db.query(GroupBuy)
        .filter(
            GroupBuy.deadline < at,
            GroupBuy.deadline > at - LOOK_BACK,
            GroupBuy.status != "open",
            GroupBuy.id.in_(db.query(GroupBuyWaitlist.group_buy_id)),
        )
        .order_by(GroupBuy.id)
        .with_for_update(skip_locked=True)
        .all()
    )
    mails = []
    for gb in over:
        with one_row(db, "group_buy_waitlist_closed", str(gb.id)):
            mails.append(_empty_list(db, gb))
    db.commit()
    for mail in mails:
        if mail:
            mail()
    return len(mails)
