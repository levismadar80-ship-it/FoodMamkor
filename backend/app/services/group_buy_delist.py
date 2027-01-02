"""
Module:   group_buy_delist
Purpose:  When an admin takes a business off the site, cancel its live group
          buys and tell their participants (MEH-2498).
Touches:  group_buys (status), group_buy_commits + users (read, for recipients),
          Resend via group_buy_notifications (background task).
Does NOT: decide WHEN a business leaves the site — the admin routes that
          move a producer out of 'approved' (admin.toggle_producer_status,
          admin.reject_producer) and the two routes that
          delete one (admin.admin_delete_producer, auth.delete_account — MEH-2503)
          call this. Does not commit: the caller commits the producer change and
          these cancellations together.
Also:     withdraw_user_commits — a participant deleting her account leaves her
          live group buys the way DELETE /group-buys/{id}/commit does (MEH-2503).
Related:  public_group_buys_query (MEH-2484 — why a hidden group buy
          strands its participants) · group_buy_notifications
          .send_cancelled_notifications(delisted=True).
History:  MEH-2498 (creation) · MEH-2503 (delete paths + withdraw_user_commits) ·
          MEH-4467 (a deletion that drops a group below its goal is told).
"""

from datetime import timedelta
from typing import Any

from fastapi import BackgroundTasks
from sqlalchemy import and_, func, or_
from sqlalchemy.orm import Session

from app.models.models import GroupBuy, GroupBuyCommit, Producer, User
from app.services import billing_ledger
from app.services import group_buy_capacity as capacity
from app.services.buyer_language import CustomerEmail
from app.services.group_buy_closing import close_group_list
from app.services.group_buy_notifications import send_cancelled_notifications
from app.services.group_buy_state import move
from app.utils.clock import utc_now
from app.constants import GROUP_BUY_LIVE_STATUSES

# Statuses a participant is still waiting on. fulfilled/cancelled are final.
LIVE_STATUSES = GROUP_BUY_LIVE_STATUSES


def _live_query(db: Session, producer: Producer) -> Any:
    """The business's open/funded group buys — one filter for the cancel and
    for the count an admin sees before she blocks the owner (MEH-3375)."""
    return db.query(GroupBuy).filter(
        GroupBuy.producer_id == producer.id,
        GroupBuy.status.in_(LIVE_STATUSES),
    )


def count_live_commits(db: Session, producer: Producer) -> int:
    """MEH-3375: how many people joined a live group buy of ``producer`` —
    the people cancel_live_group_buys would mail (its own users excluded, as
    there). Reads only."""
    live_ids = [gb.id for gb in _live_query(db, producer).all()]
    if not live_ids:
        return 0
    return int(
        db.query(func.count(GroupBuyCommit.id))
        .join(User, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id.in_(live_ids))
        .filter(_not_own(producer))
        .scalar()
        or 0
    )


def _not_own(producer: Producer) -> Any:
    """A participant outside ``producer`` — the people a delist mails."""
    return (User.producer_id.is_(None)) | (User.producer_id != producer.id)


def cancel_live_group_buys(
    db: Session, producer: Producer, background_tasks: BackgroundTasks
) -> int:
    """Cancel every open/funded group buy of ``producer``; return how many.

    Rows are locked (as in group_buys.update_group_buy_status) so a participant
    joining in the same instant cannot flip one open→funded underneath us.
    Recipients are resolved now, while the session is open; the background task
    gets plain strings. The business's own users are not mailed — the owner may
    have joined her own group, and she is told about the decision separately.
    """
    # Imported here: prepay_refunds -> booking_cancellations -> this module.
    from app.services.prepay_refunds import (
        group_buy_cancel_mails,
        group_payers,
        queue_mails,
    )

    live: list[GroupBuy] = _live_query(db, producer).with_for_update().all()
    # A group whose pickup was moved later may have been counted already, and
    # now nobody gets it (MEH-3180). Read before the groups are closed.
    ids = [gb.id for gb in live]
    joins = _joins_ahead(db, GroupBuyCommit.group_buy_id.in_(ids)).all()
    billing_ledger.take_back_group_buy(db, joins)
    for gb in live:
        # MEH-3897: a funded group may hold payments made to the business's
        # own link; its owners are told what to return (read before the write).
        queue_mails(background_tasks, group_buy_cancel_mails(db, gb, "delisted"))
        payers = group_payers(db, gb)
        emails: list[str] = [
            CustomerEmail(email, locale)
            for email, locale in db.query(User.email, User.locale)
            .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
            .filter(GroupBuyCommit.group_buy_id == gb.id)
            .filter(_not_own(producer))
            .filter(User.email_verified.is_(True))  # MEH-4900
            .all()
        ]
        move(gb, "cancelled")
        close_group_list(db, gb, background_tasks)  # MEH-4467
        if emails:
            background_tasks.add_task(
                send_cancelled_notifications,
                emails,
                gb.title,  # type: ignore[arg-type]
                producer.name,  # type: ignore[arg-type]
                str(gb.id),
                delisted=True,
                test_cause=bool(producer.is_test),  # MEH-2952
                payers=payers,
            )
    return len(live)


def _joins_ahead(db: Session, *whose: Any) -> Any:
    """Joins to live groups that were not handed over yet."""
    from app.services.billing_unmarked_orders import GROUP_DAYS_TO_HAND_OVER

    now = utc_now()
    return (
        db.query(GroupBuyCommit)
        .join(GroupBuy, GroupBuy.id == GroupBuyCommit.group_buy_id)
        .filter(
            *whose,
            GroupBuy.status.in_(LIVE_STATUSES),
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


def commits_ahead(db: Session, user: User) -> Any:
    """Her joins to live groups she did not get yet."""
    return _joins_ahead(db, GroupBuyCommit.user_id == user.id)


def withdraw_user_commits(
    db: Session, user: User, background_tasks: BackgroundTasks
) -> None:
    """Before ``user`` is deleted, settle the live group buys she joined.

    Her commit rows go with her (DB ON DELETE CASCADE, passive_deletes on the
    backref), so nothing here deletes them. What the cascade cannot do is the
    funded→open revert that group_buys.cancel_commit does when a leave drops a
    group below ``min_participants`` — without it a group would keep claiming
    it reached its goal with too few people. Rows are locked as cancel_commit
    locks them. ``funded_notified_at`` is left alone (MEH-1651). The business
    and those who stayed hear of the drop as after any leave (MEH-4467).
    Closed groups (fulfilled / cancelled) are a record and stay as they are,
    and so is a funded group whose deadline passed: cancel_commit refuses a
    leave by then, and an `open` one would be cancelled by the next expiry run
    although it reached its goal.
    """
    # Here, not at the top: goal_flap imports booking_cancellations, which
    # imports this module.
    from app.services.group_buy_goal_flap import notify_below_goal

    # A group whose pickup was moved later may have been counted already: she
    # will not get it, so the business does not pay for it (MEH-3180).
    billing_ledger.take_back_group_buy(db, commits_ahead(db, user).all())
    funded = (
        db.query(GroupBuy)
        .join(GroupBuyCommit, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(
            GroupBuyCommit.user_id == user.id,
            GroupBuy.status == "funded",
            GroupBuy.deadline >= utc_now(),
        )
        .with_for_update(of=GroupBuy)
        .all()
    )
    for gb in funded:
        remaining = (
            db.query(func.count(GroupBuyCommit.id))
            .filter(
                GroupBuyCommit.group_buy_id == gb.id,
                GroupBuyCommit.user_id != user.id,
            )
            .scalar()
        )
        if not capacity.at_goal(gb, remaining):  # MEH-4802: counts off-site people
            move(gb, "open")
            if gb.producer_id != user.producer_id:  # her own business goes too
                notify_below_goal(db, gb, background_tasks, user.id)


def offer_places_she_leaves(
    db: Session, user: User, background_tasks: BackgroundTasks
) -> None:
    """MEH-4467 (31): when an account is deleted, its places in live group
    buys go to whoever waits, as after a leave (routers/group_buys.py) and
    an admin's block (blocked_customer_orders._leave_group_buys). Her rows
    go now, not with the cascade, so the count of free places no longer
    holds them. After withdraw_user_commits, which locked the funded ones;
    the groups are locked here in id order, as the leave locks them."""
    # Here, not at the top, as in withdraw_user_commits.
    from app.services.group_buy_goal_flap import tell_units_changed
    from app.services.prepay_refunds import member_may_have_paid

    groups = (
        db.query(GroupBuy)
        .join(GroupBuyCommit, GroupBuyCommit.group_buy_id == GroupBuy.id)
        .filter(
            GroupBuyCommit.user_id == user.id,
            GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
        )
        .order_by(GroupBuy.id)
        .with_for_update(of=GroupBuy)
        .all()
    )
    if not groups:
        return
    hers = db.query(GroupBuyCommit).filter(
        GroupBuyCommit.user_id == user.id,
        GroupBuyCommit.group_buy_id.in_([gb.id for gb in groups]),
    )
    # Those businesses read of her leaving in the refund note already.
    noted = {c.group_buy_id for c in hers if member_may_have_paid(c.group_buy, c)}
    hers.delete(synchronize_session="fetch")
    db.flush()
    for gb in groups:
        db.refresh(gb, ["commits"])
        if gb.producer_id != user.producer_id:  # her own business goes too
            capacity.offer_freed_place(db, gb, background_tasks)
            if gb.id not in noted:
                tell_units_changed(db, gb, background_tasks)
