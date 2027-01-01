# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   group_buy_join_mails
Purpose:  The emails a join sets off: the group reached its goal, a late
          joiner's, and the confirmation of a join below the goal.
Touches:  group_buys.funded_notified_at (stamped once); reads who joined.
Does NOT: write the texts (group_buy_notifications.py) or commit: the caller
          holds the row lock and commits.
Related:  app/routers/group_buys.py, app/routers/group_buy_capacity.py,
          app/services/group_buy_goal_flap.py
History:  MEH-4467 (moved out of routers/group_buys.py, no behaviour change)
"""

from datetime import datetime
from typing import cast

from app.models.models import GroupBuy, GroupBuyCommit, User
from app.services import group_buy_capacity as capacity
from app.services.business_owner import owner_email
from app.services.buyer_language import (
    CustomerEmail,
    Worded,
    in_every_language,
    words_in,
)
from app.services.group_buy_goal_flap import notify_back_at_goal
from app.services.group_buy_notifications import (
    notify_participant_joined,
    send_funded_notifications,
)
from app.services.group_buy_pickup_place import pickup_text
from app.services.group_buy_price_text import unit_price_lines
from app.services.seller_details import seller_line
from app.utils.clock import utc_now
from fastapi import BackgroundTasks
from sqlalchemy.orm import Session


def _maybe_notify_funded(
    gb: GroupBuy, db: Session, background_tasks: BackgroundTasks
) -> None:
    """MEH-1651: latch + queue the open->funded notification pair.

    Guarded by `funded_notified_at IS NULL` — a one-way latch, so the
    funded -> open -> funded flap around `min_participants` notifies exactly
    once. Caller holds the `gb` row lock (MEH-773) and owns the commit; this
    only stamps the marker in the same transaction, so the stamp and the
    threshold crossing can never diverge.

    Recipients are resolved HERE, while the request-scoped Session is open, and
    handed to the background task as plain strings — a background task must
    never touch `db`, which is closed once the response is sent.
    """
    if gb.funded_notified_at is not None:
        # MEH-3311: back at the goal after a drop → participants hear it once,
        # the business every time (MEH-4467).
        notify_back_at_goal(db, gb, background_tasks)
        return

    # Requires the caller to have flushed the new commit, or the participant
    # who triggered the funding is missing from their own notification.
    participant_emails = [
        CustomerEmail(email, locale)
        for email, locale in db.query(User.email, User.locale)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .filter(User.email_verified.is_(True))  # MEH-4900: an address she proved
        .all()
    ]
    if not participant_emails:
        # MEH-4802: the business's own off-site number opened the price and
        # nobody joined here yet. No one to tell, and the one-time email must
        # wait for them (the number may also be a typo).
        return
    owner_address = owner_email(db, gb.producer_id)

    # MEH-1454: naive datetime. sa.DateTime() is naive and this module uses
    # utc_now() throughout — an aware value here breaks comparisons.
    gb.funded_notified_at = utc_now()

    background_tasks.add_task(
        send_funded_notifications,
        owner_address,
        participant_emails,
        gb.title,
        gb.producer.name if gb.producer else "",
        str(gb.id),
        str(gb.producer_id),
        # MEH-2952: a test business's group buy mails nobody.
        test_cause=bool(gb.producer and gb.producer.is_test),
        pickup=pickup_text(gb),  # MEH-3597
        joined=capacity.all_people(gb, len(participant_emails)),  # MEH-4802
        seller=_group_seller_line(db, gb),
        prices=unit_price_lines(db, gb),
    )


def _group_seller_line(db: Session, gb: GroupBuy) -> Worded:
    # MEH-4467: read while the Session is open, handed on as text.
    if not gb.producer:
        return ""
    return in_every_language(lambda at: seller_line(db, gb.producer, words_in(at)))


def _notify_late_joiner(
    db: Session, gb: GroupBuy, user: User, background_tasks: BackgroundTasks
) -> None:
    """MEH-3289: a join to an already-funded group gets the existing funded
    email, to her alone. The group-wide send is latched (funded_notified_at,
    MEH-1651) and never fires again, so without this she would never get the
    «how to arrange your order» email the others got."""
    if not user.email or not user.email_verified:  # MEH-4900: as _confirm_join
        return
    if gb.refunded_notified_at is not None:
        # MEH-4467: she is told here, so the next return to the goal
        # (notify_back_at_goal) does not tell her a second time.
        gb.refunded_notified_at = utc_now()  # type: ignore[assignment]
    background_tasks.add_task(
        send_funded_notifications,
        None,
        [CustomerEmail(user.email, user.locale)],
        str(gb.title),
        gb.producer.name if gb.producer else "",
        str(gb.id),
        str(gb.producer_id),
        test_cause=bool(gb.producer and gb.producer.is_test),  # MEH-2952
        pickup=pickup_text(gb),  # MEH-3597
        late_joiner=True,
        seller=_group_seller_line(db, gb),
        prices=unit_price_lines(db, gb),
    )


def _confirm_join(  # noqa: PLR0913 — +db, for the seller's line
    db: Session,
    gb: GroupBuy,
    user: User,
    commit: GroupBuyCommit,
    joined: int,
    background_tasks: BackgroundTasks,
) -> None:
    """MEH-3591: a join that left the group below its goal gets a confirmation.

    The other two branches above already email her (the funded email), so
    this one never doubles it. Queued before the commit like the funded mail;
    a failed commit raises and the task never runs.
    """
    # Unverified address: no mail. Otherwise join/leave in a loop on a
    # registered-but-unverified victim address would mail it from our domain
    # (fresh reviewer, MEH-3591).
    if not user.email or not user.email_verified:
        return
    background_tasks.add_task(
        notify_participant_joined,
        CustomerEmail(user.email, user.locale),
        str(gb.title),
        int(commit.quantity),
        joined,
        int(gb.min_participants),
        cast(datetime, gb.deadline),
        str(gb.id),
        # MEH-2952: a test joiner sends nothing. A test business's group is
        # not public (404 above), so no real join reaches here for one.
        test_cause=bool(user.is_test),
        seller=_group_seller_line(db, gb),
    )
