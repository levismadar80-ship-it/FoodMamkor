"""
Module:   group_buy_capacity
Purpose:  What a group buy may still take — people, units, an open/closed
          switch — and who is told when a place frees (MEH-3592).
Touches:  group_buys (read), group_buy_commits (counts), group_buy_waitlist
          (rows, offered_at), users (emails, read). Emails are queued by the
          caller through group_buy_notifications after the commit.
Does NOT: own status transitions (services/group_buy_state.py OWNER_TRANSITIONS),
          the funded latch (MEH-1651) or the below-goal flap (MEH-3311).
Related:  routers/group_buys.py::commit_to_group_buy / ::cancel_commit /
          ::update_commit / ::update_group_buy_settings / waitlist routes;
          services/registration_waitlist.py (the events waitlist, MEH-3314 —
          same «first not yet offered, place not held» rule).
History:  MEH-3592 (creation).
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import exists, func, or_
from sqlalchemy.orm import Session, object_session

from app.models.models import GroupBuy, GroupBuyCommit, GroupBuyWaitlist, User
from app.rate_limit import TOO_MANY_TODAY, budget_left, within_budget
from app.sentry import one_row
from app.services import own_business  # MEH-3691
from app.services.business_owner import owner_email
from app.services.buyer_language import CustomerEmail
from app.services.email import emails_owed_in
from app.services.group_buy_notifications import (
    notify_waitlist_place,
    send_late_joiner_to_producer,
    send_waitlist_place,
)
from app.utils.clock import utc_now
from app.api_errors import api_error_detail
from app.constants import GROUP_BUY_LIVE_STATUSES

# MEH-3022: a waitlist longer than this would never be reached, and each row is
# a stranger's account. Same number as the events waitlist (MEH-3314).
WAITLIST_MAX = 50

# MEH-3592: Kickstarter's rule — in the last 24 hours a backer may not cancel
# if that drops a funded project below its goal. A last-minute leave would
# otherwise cancel the group for everyone (the daily job, MEH-3287).
LAST_CALL = timedelta(hours=24)

# MEH-3592 review: an offered row is offered again after this long, if the
# place went to someone else; and at most this many emails per freed batch.
# MEH-4467: an hour under a day, so that the evening job finds the offer it made
# yesterday at the same hour already over.
REOFFER_AFTER = timedelta(hours=23)
OFFER_BATCH = 10

JOINS_CLOSED = "בית העסק עצר את ההצטרפות לקבוצה הזאת"
FULL = "קבוצת הרכישה מלאה"
LAST_CALL_REFUSED = (
    "אי אפשר לבטל עכשיו: נשארו פחות מ-24 שעות, ובלעדיכם הקבוצה תרד מתחת ליעד"
)
# MEH-3691: copy approved word for word by Sapir, 22/11.
OWN_GROUP = "אי אפשר להצטרף לקבוצת הרכישה של בית עסק בבעלות החשבון הזה"


# MEH-4900: joining, leaving and changing the quantity mail the business, and a
# new pickup time mails everyone who joined.
CHANGES_PER_MEMBER = "10/day"
NOTICES_PER_GROUP = "10/day"


def refuse_many_changes(gb: GroupBuy, user: User) -> None:
    """One member joins, or changes her quantity, a few times a day."""
    if not within_budget(CHANGES_PER_MEMBER, "group-buy-member", gb.id, user.id):
        raise HTTPException(status_code=429, detail=TOO_MANY_TODAY)


def refuse_many_notices(gb: GroupBuy, what: str, after: BackgroundTasks) -> None:
    """A change that mails the members can be made a few times a day, each kind
    on its own: moving the pickup time never blocks an allergen fix. It is
    refused, not saved in silence, so nobody comes at an old hour. Counted once
    the answer is sent, so a save that failed is free."""
    scope = f"group-buy-{what}"
    if not budget_left(NOTICES_PER_GROUP, scope, gb.id):
        raise HTTPException(status_code=429, detail=TOO_MANY_TODAY)
    after.add_task(within_budget, NOTICES_PER_GROUP, scope, gb.id)


def refuse_own_group(gb: GroupBuy, user: User) -> None:
    """MEH-3691: the business's own account neither joins its group nor waits
    for a place in it. A self-join counted towards the minimum and misled the
    other buyers; a waitlist row held a freed place for someone who cannot
    take it."""
    own_business.refuse_own_business(user, gb.producer_id, OWN_GROUP)


def counts(db: Session, gb_id: Any) -> tuple[int, int]:
    """(participants, units) under the caller's row lock — never the cached
    `gb.commits` relationship, which can be stale (MEH-773)."""
    people, units = (
        db.query(
            func.count(GroupBuyCommit.id),
            func.coalesce(func.sum(GroupBuyCommit.quantity), 0),
        )
        .filter(GroupBuyCommit.group_buy_id == gb_id)
        .one()
    )
    return int(people or 0), int(units or 0)


# MEH-4802: below, `people` and `units` are always the site's joins (counts());
# what the business took off the site is added here and nowhere else, so no
# caller can count it twice or price by it.


def outside(gb: GroupBuy) -> tuple[int, int]:
    """(people, units) the business wrote down as taken off the site."""
    return int(gb.outside_participants or 0), int(gb.outside_units or 0)


def all_people(gb: GroupBuy, people: int) -> int:
    """Everyone in the group: on the site and off it."""
    return people + outside(gb)[0]


def at_goal(gb: GroupBuy, people: int) -> bool:
    """MEH-4802 (Sapir 24/12): people who joined off the site count too."""
    return all_people(gb, people) >= int(gb.min_participants)


def units_left(gb: GroupBuy, units: int) -> int | None:
    if gb.max_units is None:
        return None
    return max(0, int(gb.max_units) - units - outside(gb)[1])


def is_full(gb: GroupBuy, people: int, units: int) -> bool:
    """No room for one more participant with one unit."""
    if gb.max_participants and all_people(gb, people) >= gb.max_participants:
        return True
    left = units_left(gb, units)
    return left is not None and left < 1


def takes_joins(gb: GroupBuy) -> bool:
    """People may still join: live, before its deadline, and the business did
    not close joining. Room is a separate question (is_full)."""
    return (
        gb.status in GROUP_BUY_LIVE_STATUSES
        and gb.joins_closed_at is None
        and bool(gb.deadline >= utc_now())
    )


def refuse_unless_room(
    gb: GroupBuy, people: int, units: int, add_people: int, add_units: int
) -> None:
    """400 when the join (or a bigger quantity) would pass either cap."""
    if gb.joins_closed_at is not None and add_people:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("group_buy_joining_paused", JOINS_CLOSED),
        )
    if (
        add_people
        and gb.max_participants
        and all_people(gb, people) + add_people > gb.max_participants
    ):
        raise HTTPException(
            status_code=400, detail=api_error_detail("group_buy_full", FULL)
        )
    left = units_left(gb, units)
    if left is not None and add_units > left:
        if left < 1:
            raise HTTPException(
                status_code=400, detail=api_error_detail("group_buy_full", FULL)
            )
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_units_left",
                "נשארו רק {units_left} יחידות בקבוצה הזאת",
                units_left=left,
            ),
        )


def refuse_last_call_drop(gb: GroupBuy, remaining_people: int) -> None:
    """MEH-3592: in the last 24 h, a leave may not take a funded group below
    its goal."""
    if (
        gb.status == "funded"
        and not at_goal(gb, remaining_people)
        and gb.deadline - utc_now() < LAST_CALL
    ):
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_last_call_cancel_refused", LAST_CALL_REFUSED
            ),
        )


def waitlist_count(db: Session, gb_id: Any) -> int:
    return int(
        db.query(func.count(GroupBuyWaitlist.id))
        .filter(GroupBuyWaitlist.group_buy_id == gb_id)
        .scalar()
        or 0
    )


def drop_from_waitlist(db: Session, gb_id: Any, user_id: Any) -> None:
    db.query(GroupBuyWaitlist).filter(
        GroupBuyWaitlist.group_buy_id == gb_id, GroupBuyWaitlist.user_id == user_id
    ).delete(synchronize_session=False)


def is_waitlisted(gb: GroupBuy, user_id: Any) -> bool:
    """One EXISTS query, not the whole waitlist relationship."""
    db = object_session(gb)
    if db is None:
        return False
    return (
        db.query(
            exists().where(
                GroupBuyWaitlist.group_buy_id == gb.id,
                GroupBuyWaitlist.user_id == user_id,
            )
        ).scalar()
        is True
    )


def _next_in_line(
    db: Session, gb_id: Any, left: int | None, skip: set[Any], never_only: bool
) -> GroupBuyWaitlist | None:
    """The first row never offered, else the oldest offered more than
    REOFFER_AFTER ago — so a place taken back (a quantity toggled down and up,
    a leave and a rejoin) cannot spend every row's only offer (MEH-3592 review)."""
    q = db.query(GroupBuyWaitlist).filter(
        GroupBuyWaitlist.group_buy_id == gb_id,
        or_(
            GroupBuyWaitlist.offered_at.is_(None),
            GroupBuyWaitlist.offered_at < utc_now() - REOFFER_AFTER,
        ),
        # MEH-4467: a blocked account cannot sign in to take the place.
        GroupBuyWaitlist.user_id.in_(
            db.query(User.id).filter(User.is_blocked.isnot(True))
        ),
    )
    if skip:
        q = q.filter(GroupBuyWaitlist.id.notin_(skip))
    if never_only:
        q = q.filter(GroupBuyWaitlist.offered_at.is_(None))
    if left is not None:
        q = q.filter(GroupBuyWaitlist.quantity <= left)
    return q.order_by(
        GroupBuyWaitlist.offered_at.asc().nullsfirst(),
        GroupBuyWaitlist.created_at.asc(),
    ).first()


def offer_freed_place(
    db: Session,
    gb: GroupBuy,
    background_tasks: BackgroundTasks,
    never_only: bool = False,
) -> int:
    """Places freed: email the next waitlisted visitors in line, one per free
    place (at most OFFER_BATCH a call), and stamp offered_at. The place is not
    held. Caller holds the row lock and commits. Returns how many were told."""
    if not takes_joins(gb):
        return 0
    people, units = counts(db, gb.id)
    free_people = (
        gb.max_participants - all_people(gb, people)
        if gb.max_participants
        else OFFER_BATCH
    )
    left = units_left(gb, units)
    told = 0
    skip: set[Any] = set()
    while told < min(free_people, OFFER_BATCH) and (left is None or left >= 1):
        row = _next_in_line(db, gb.id, left, skip, never_only)
        if row is None:
            break
        skip.add(row.id)
        member = db.get(User, row.user_id)
        if member is None or not member.email or not member.email_verified:
            continue  # an offer to nobody is not spent
        row.offered_at = utc_now()  # type: ignore[assignment]
        background_tasks.add_task(
            send_waitlist_place,
            CustomerEmail(member.email, member.locale),
            str(gb.title),
            str(gb.id),
            test_cause=bool(gb.producer and gb.producer.is_test),
        )
        told += 1
        if left is not None:
            left -= int(row.quantity or 1)
    return told


def pass_on_missed_places(db: Session) -> int:
    """MEH-4467: a place offered over a day ago that nobody took goes to the
    next in line, as for events (registration_waitlist.py). Only a group where
    no offer stands now, and only whoever was never offered a place. Once a
    day, with the pickup reminders. Returns how many were told."""
    offered_at, day_ago = GroupBuyWaitlist.offered_at, utc_now() - REOFFER_AFTER
    missed = (
        db.query(GroupBuyWaitlist.group_buy_id)
        .group_by(GroupBuyWaitlist.group_buy_id)
        .having(func.max(offered_at) < day_ago)
        .having(func.count(offered_at) < func.count())
    )
    told = 0
    for (gb_id,) in missed.all():
        with one_row(db, "group_buy_next_in_line", str(gb_id)):
            gb = db.query(GroupBuy).filter(GroupBuy.id == gb_id).with_for_update()
            group = gb.populate_existing().one()
            # Asked again under the lock: a leave, or this job in a second
            # process, may have made an offer since.
            if missed.filter(GroupBuyWaitlist.group_buy_id == gb_id).first() is None:
                continue
            queued = BackgroundTasks()
            found = offer_freed_place(db, group, queued, never_only=True)
            with emails_owed_in(db):
                mail: Any  # BackgroundTask types its arguments as object
                for mail in queued.tasks:
                    # Not send_waitlist_place, which hides a failure: here one
                    # has to undo the stamp.
                    to, title, group_id = mail.args
                    is_test = mail.kwargs["test_cause"]
                    notify_waitlist_place(to, title, group_id, test_cause=is_test)
            db.flush()
            told += found
    db.commit()
    return told


def tell_owner_of_late_join(
    db: Session, gb: GroupBuy, background_tasks: BackgroundTasks
) -> None:
    """MEH-3592: a join to a funded group — the business hears it."""
    owner = owner_email(db, gb.producer_id)
    people, units = counts(db, gb.id)
    out_people, out_units = outside(gb)  # MEH-4802: the owner's own totals
    background_tasks.add_task(
        send_late_joiner_to_producer,
        owner,
        str(gb.title),
        people + out_people,
        units + out_units,
        str(gb.id),
        test_cause=bool(gb.producer and gb.producer.is_test),
    )
