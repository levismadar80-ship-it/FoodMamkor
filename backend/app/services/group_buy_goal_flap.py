"""
Module:   group_buy_goal_flap
Purpose:  A funded group buy can drop below its minimum when someone leaves,
          and then cross it again. The participants hear about both, once
          each: «the group dropped below its goal» to those who stayed, then
          the funded email again to everyone when it is back at the goal.
          Whoever joins after that is told once too, the next time the group
          reaches the goal: her join email promised it.
          The business, which prepares by the count, hears of EVERY drop and
          every return (MEH-4467).
Touches:  group_buys (two one-way stamps), users + group_buy_commits (read,
          for recipients), Resend via send_email (background task).
Does NOT: change the status (the callers do) or touch `funded_notified_at`
          (MEH-1651 keeps it one-way).
Related:  routers/group_buys.py::cancel_commit, ::_maybe_notify_funded;
          services/group_buy_delist.py::withdraw_user_commits (a deleted
          account leaves its groups the same way);
          services/group_buy_notifications.py (the funded email reused here)
History:  MEH-3311 (creation) · MEH-4467 (the business hears; account deletion)
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.models import GroupBuy, GroupBuyCommit, User
from app.services import group_buy_capacity as capacity
from app.services.booking_cancellations import owner_emails
from app.services.booking_still_true import cause_ref
from app.services.buyer_language import (
    CustomerEmail,
    booking_words,
    email_language,
    language_frame,
    language_site_url,
)
from app.services.email import send_email
from app.services.group_buy_notifications import (
    BusinessNews,
    business_back_at_goal,
    business_below_goal,
    send_business_news,
    business_units_changed,
    send_funded_notifications,
)
from app.services.group_buy_pickup_place import pickup_text
from app.services.group_buy_price_text import unit_price_lines
from app.utils.clock import utc_now

# DO NOT interpolate a participant list, phone, or email into the body below
#        (MEH-1651 privacy contract, group_buy_notifications.py header).


def participant_emails(
    db: Session,
    gb: GroupBuy,
    leaving_user_id: Any = None,
    joined_after: datetime | None = None,
) -> list[str]:
    # The session does not autoflush, so the leaver's row may still be there:
    # she is excluded by id, never by relying on the delete being flushed.
    query = (
        db.query(User.email, User.locale)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .filter(User.email_verified.is_(True))  # MEH-4900: an address she proved
    )
    if leaving_user_id is not None:
        query = query.filter(User.id != leaving_user_id)
    if joined_after is not None:
        query = query.filter(GroupBuyCommit.created_at > joined_after)
    return sorted({CustomerEmail(e, locale) for e, locale in query.all() if e})


def _join_count(db: Session, gb: GroupBuy, leaving_user_id: Any = None) -> int:
    query = db.query(GroupBuyCommit).filter(GroupBuyCommit.group_buy_id == gb.id)
    if leaving_user_id is not None:  # her row may still be there, as above
        query = query.filter(GroupBuyCommit.user_id != leaving_user_id)
    # MEH-4802: the goal beside it counts the off-site people too.
    return capacity.all_people(gb, query.count())


def _tell_business(
    db: Session, gb: GroupBuy, background_tasks: BackgroundTasks, news: BusinessNews
) -> None:
    if gb.producer is None:
        return
    emails = owner_emails(db, gb.producer)
    if emails:
        background_tasks.add_task(
            send_business_news,
            emails,
            news,
            test_cause=bool(gb.producer.is_test),
            group_buy_id=str(gb.id),
        )


def tell_units_changed(
    db: Session, gb: GroupBuy, background_tasks: BackgroundTasks
) -> None:
    """MEH-4467: a member of a group that stays at its goal left or changed how
    many. Not for a drop below it, which has its own email. After the flush."""
    if gb.status != "funded":
        return
    people, units = capacity.counts(db, gb.id)
    more_people, more_units = capacity.outside(gb)
    news = business_units_changed(
        str(gb.title or ""), people + more_people, units + more_units, str(gb.id)
    )
    _tell_business(db, gb, background_tasks, news)


def _facts(gb: GroupBuy) -> dict[str, Any]:
    return {
        "title": str(gb.title or ""),
        "producer_name": str(gb.producer.name if gb.producer else ""),
        "group_buy_id": str(gb.id),
        "test_cause": bool(gb.producer and gb.producer.is_test),  # MEH-2952
    }


def send_below_goal_emails(  # noqa: PLR0913 — keyword facts of one email
    emails: list[str],
    title: str,
    producer_name: str,
    group_buy_id: str,
    test_cause: bool = False,
    *,
    someone_left: bool = True,
) -> None:
    """BackgroundTask: one email per participant who stayed. Never raises
    past one recipient — send_email is fail-open. `someone_left` is False when
    the business lowered its own off-site number (MEH-4802)."""
    for to in emails:
        locale = email_language(to)
        words = booking_words(locale)
        what = (
            words.GROUP_BELOW_SOMEONE_LEFT
            if someone_left
            else words.GROUP_BELOW_NUMBER_CHANGED
        )
        subject = words.GROUP_BELOW_SUBJECT.format(title=title)
        body = words.GROUP_BELOW_BODY.format(
            what=what.format(title=title, business=producer_name),
            group_url=f"{language_site_url(locale)}/group-buys/{group_buy_id}",
        )
        send_email(
            to,
            subject,
            body,
            **language_frame(to, subject, body),
            test_cause=test_cause,
            kind="group_buy_below_goal",
            about=cause_ref("group_buy", group_buy_id),
        )


def notify_below_goal(
    db: Session,
    gb: GroupBuy,
    background_tasks: BackgroundTasks,
    leaving_user_id: Any = None,
    *,
    someone_left: bool = True,
) -> int:
    """Call after the leave and the status set back to open. Sends
    only if the group was announced as funded: to the business every time, to
    the participants only the first time. Returns how many participants were
    queued."""
    if gb.funded_notified_at is None:
        return 0
    if someone_left:  # MEH-4802: a drop by its own number is no news to it
        joins = _join_count(db, gb, leaving_user_id)
        news = business_below_goal(str(gb.title or ""), joins, int(gb.min_participants))
        _tell_business(db, gb, background_tasks, news)
    if gb.below_goal_notified_at is not None:
        return 0
    emails = participant_emails(db, gb, leaving_user_id)
    gb.below_goal_notified_at = utc_now()
    if emails:
        f = _facts(gb)
        background_tasks.add_task(
            send_below_goal_emails,
            emails,
            f["title"],
            f["producer_name"],
            f["group_buy_id"],
            test_cause=f["test_cause"],
            someone_left=someone_left,
        )
    return len(emails)


def notify_back_at_goal(
    db: Session, gb: GroupBuy, background_tasks: BackgroundTasks
) -> int:
    """Call when a join re-crosses the minimum of a group whose funded email
    already went out (the latch is set). The business hears it every time;
    every participant gets the funded email again, once — only if they were
    told it dropped. From the second return on, only whoever joined since the
    last such email gets it (MEH-4467): the stamp moves with each one, so
    nobody is told twice."""
    news = business_back_at_goal(str(gb.title or ""), _join_count(db, gb), str(gb.id))
    _tell_business(db, gb, background_tasks, news)
    if gb.below_goal_notified_at is None:
        return 0
    emails = participant_emails(db, gb, joined_after=gb.refunded_notified_at)  # type: ignore[arg-type]
    if emails:
        # MEH-4802: stamped only when someone is told; off-site people alone
        # can take an empty group back to its goal.
        gb.refunded_notified_at = utc_now()  # type: ignore[assignment]
        f = _facts(gb)
        background_tasks.add_task(
            send_funded_notifications,
            None,  # the business has its own email, above
            emails,
            f["title"],
            f["producer_name"],
            f["group_buy_id"],
            str(gb.producer_id),
            test_cause=f["test_cause"],
            pickup=pickup_text(gb),  # MEH-3597
            prices=unit_price_lines(db, gb),
        )
    return len(emails)
