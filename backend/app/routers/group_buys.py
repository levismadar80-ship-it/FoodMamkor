"""MEH-52: Group buy endpoints — commit counter + price unlock."""

from typing import Any, get_args
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy.orm import selectinload, Session

from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_verified_email,
    require_admin,
    require_producer,
    require_verified_producer,
)
from app.database import get_db
from app.models.models import GroupBuy, GroupBuyCommit, Producer, User
from app.rate_limit import limiter, public_read_key
from app.services import capabilities  # MEH-3180
from app.services import create_once
from app.schemas.schemas import (
    GroupBuyCommitRequest,
    GroupBuyCreate,
    GroupBuyDetail,
    GroupBuyOut,
    GroupBuyStatusOut,
    GroupBuyStatusUpdate,
)
from app.schemas.group_buys_requests import GroupBuyStatus
from app.schemas.group_buy_counts import GroupBuyStatusCountsOut
from app.schemas.payment_link import reservation_timing  # MEH-3897
from app.services.prepay_refunds import (  # MEH-3897
    group_buy_leave_mails,
    member_may_have_paid,
    queue_mails,
)
from app.services.group_buy_goal_flap import notify_below_goal, tell_units_changed
from app.services.buyer_language import CustomerEmail
from app.services.group_buy_notifications import send_group_left
from app.services.order_access import OrderAccess, require_hand_over_access  # MEH-4461
from app.services import group_buy_capacity as capacity  # MEH-3592
from app.services import group_buy_no_show as no_show  # MEH-3735
from app.services.offer_supply import (
    group_buy_tab_query,
    is_group_buy_public,
    public_group_buys_query,
)
from app.schemas.seller_details import SellerDetailsOut  # MEH-4467
from app.services.seller_details import (  # MEH-4467
    SellerDetails,
    group_buy_on_sale,
    seller_details,
)
from app.services.group_buy_no_show import group_or_404
from app.utils.clock import utc_now
from app.listing_filters import PUBLIC_STATUS_TABS
from app.api_errors import api_error_detail
from app.services.group_buy_views import _enrich, close_stopped
from app.services.group_buy_join_mails import (
    _maybe_notify_funded,
    _notify_late_joiner,
    _confirm_join,
)
from app.services.group_buy_state import move
from app.services.group_buy_writes import (
    create_group_buy_for,
    change_group_buy_status,
)
from app.constants import GROUP_BUY_LIVE_STATUSES

router = APIRouter(prefix="/group-buys", tags=["group-buys"])
admin_router = APIRouter(prefix="/admin/group-buys", tags=["admin-group-buys"])
# MEH-2437: the business's own list lives under /producers/me, beside
# /producers/me/recipes, so it needs a router without the /group-buys prefix.
me_router = APIRouter(tags=["group-buys"])


PUBLIC_LIST_LIMIT = 200

# MEH-3128: the three tabs /group-buys shows (GroupBuysClient.jsx chips).


@router.get("", response_model=list[GroupBuyOut])
@limiter.limit("120/minute", key_func=public_read_key)
def list_group_buys(
    request: Request,
    city: str | None = Query(None, max_length=100),
    status: str = Query("open", max_length=20),
    # MEH-2602: the business page lists that business's own open group buys.
    producer_id: UUID | None = Query(None),
    db: Session = Depends(get_db),
) -> list[GroupBuyOut] | list[dict[str, Any]]:
    is_open = status == "open"
    q = group_buy_tab_query(db, status, city)
    if producer_id:
        q = q.filter(GroupBuy.producer_id == producer_id)
    # MEH-0000: _enrich reads len(gb.commits) and gb.producer.{name,images} for
    # EVERY row (:50, :54, :58), and both are lazy="select". Without these two
    # options the list cost 1 + N queries. The .join(Producer) in
    # public_group_buys_query does NOT populate gb.producer — it filters; only
    # contains_eager or selectinload populates.
    #
    # The owner route (:185) has carried exactly these two options since it was
    # written. The public list never did. That asymmetry is the whole bug.
    #
    # Deliberately here and NOT inside group_buy_tab_query: the /counts route
    # shares that query and only counts rows, so loading commits there would be
    # waste in the other direction.
    items = (
        q.options(
            selectinload(GroupBuy.commits),
            selectinload(GroupBuy.producer),
            selectinload(GroupBuy.pickup_location),  # MEH-3610: _enrich reads it
        )
        # MEH-4900: past tabs only grow, so a page of them is the latest ones.
        .order_by(GroupBuy.deadline.asc() if is_open else GroupBuy.deadline.desc())
        .limit(PUBLIC_LIST_LIMIT)
        .all()
    )
    rows = [_enrich(gb) for gb in (items if is_open else reversed(items))]
    return close_stopped(db, rows)


# DO NOT move this below `/{group_buy_id}` — FastAPI matches in declaration
# order, and "counts" would then fail UUID parsing (same trap as
# experiences.py /count).
@router.get("/counts", response_model=GroupBuyStatusCountsOut)
@limiter.limit("60/minute", key_func=public_read_key)
def count_group_buys_by_status(
    request: Request,
    city: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db),
) -> GroupBuyStatusCountsOut:
    """MEH-3128: how many group buys each status tab would list, so the page
    hides a tab that would open on an empty state. Numbers only."""
    return GroupBuyStatusCountsOut(
        **{s: group_buy_tab_query(db, s, city).count() for s in PUBLIC_STATUS_TABS}
    )


@me_router.get("/producers/me/group-buys", response_model=list[GroupBuyOut])
@limiter.limit("120/minute")
def list_my_group_buys(
    request: Request,
    access: OrderAccess = Depends(require_hand_over_access),  # MEH-4461
    db: Session = Depends(get_db),
) -> list[GroupBuyOut] | list[dict[str, Any]]:
    """MEH-2437: the business's own group buys, every status, newest first.

    Replaces the dashboard's four site-wide GET /group-buys calls that were
    filtered by producer_id in the browser. Order staff (MEH-3526) read it
    too, to find today's pickup and hand codes over (MEH-4461); every field
    here is public or a sum, never a buyer.
    """
    items = (
        db.query(GroupBuy)
        .options(
            selectinload(GroupBuy.commits),
            selectinload(GroupBuy.producer),
            selectinload(GroupBuy.pickup_location),  # MEH-3610
        )
        .filter(GroupBuy.producer_id == access.producer_id)
        .order_by(GroupBuy.created_at.desc())
        .all()
    )
    # MEH-3254 (D7): the business learns how many units to prepare — a sum,
    # never who asked for them (MEH-1651). Owner-only: this route, not _enrich.
    return [
        {
            **_enrich(gb),
            "units_total": sum(c.quantity or 0 for c in gb.commits),
            "outside_units": gb.outside_units or 0,  # MEH-4802
        }
        for gb in items
        if access.scope.covers_pickup_at(gb.pickup_location_id)
    ]


@router.get("/{group_buy_id}", response_model=GroupBuyDetail)
@limiter.limit("120/minute", key_func=public_read_key)
def get_group_buy(
    request: Request,
    group_buy_id: UUID,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
) -> GroupBuyDetail | dict[str, Any]:
    gb = group_or_404(db, group_buy_id)
    # MEH-2484: a stranger gets the SAME 404 when the business is not public,
    # so the row's existence does not leak. Owner and admin still see it.
    is_owner = bool(
        current_user
        and current_user.producer_id
        and current_user.producer_id == gb.producer_id
    )
    is_admin = bool(current_user and current_user.role == "admin")
    if not (is_owner or is_admin) and not is_group_buy_public(db, gb.id):  # type: ignore[arg-type]
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    out = _enrich(gb, current_user)
    # The business's own page keeps its own switch (GroupBuyOwnerSettings).
    return out if is_owner else close_stopped(db, [out])[0]


@router.get("/{group_buy_id}/seller", response_model=SellerDetailsOut)
@limiter.limit("20/minute")
def group_buy_seller(
    request: Request, group_buy_id: UUID, db: Session = Depends(get_db)
) -> SellerDetails:
    """Who sells (MEH-4467): asked for when «פרטי המוכר» is opened, and only
    while the group is public and on sale. Never part of the group itself."""
    gb = public_group_buys_query(db).filter(GroupBuy.id == group_buy_id).first()
    if (
        gb is None
        or gb.producer is None
        or not group_buy_on_sale(gb)
        or capabilities.orders_stopped(db, gb.producer_id)
    ):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    return seller_details(db, gb.producer)


@router.post("/{group_buy_id}/commit", status_code=201, response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def commit_to_group_buy(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3022 added the slowapi request
    request: Request,  # required by slowapi (MEH-3022)
    group_buy_id: UUID,
    data: GroupBuyCommitRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_verified_email),  # MEH-4900
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-773: lock the group_buy row so concurrent commits serialize.
    # Without the lock two requests can both read commits < max_participants
    # and both insert, overshooting capacity (no unique constraint guards it).
    gb = (
        db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).with_for_update().first()
    )
    # MEH-2484: a group buy whose page is 404 cannot be joined via a held link.
    if not gb or not is_group_buy_public(db, gb.id):  # type: ignore[arg-type]
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    # MEH-3289: a funded group keeps taking joins until full or past deadline.
    was_funded = gb.status == "funded"
    if gb.status not in GROUP_BUY_LIVE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_not_open", "קבוצת הרכישה אינה פתוחה להצטרפות"
            ),
        )
    if gb.deadline < utc_now():
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("group_buy_deadline_passed", "המועד האחרון חלף"),
        )
    capacity.refuse_own_group(gb, current_user)  # MEH-3691
    no_show.refuse_if_blocked(db, current_user)  # MEH-3735
    # MEH-3180: the business did not approve the payment terms. Who joined
    # before stays; a new join waits for the approval.
    if capabilities.orders_stopped(db, gb.producer_id):
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_not_open", "קבוצת הרכישה אינה פתוחה להצטרפות"
            ),
        )

    # MEH-773: fresh count under the lock — gb.commits is a cached
    # relationship and can be stale within the serialized critical section.
    # MEH-3592: people, units and the business's stop switch, in one place.
    current_count, current_units = capacity.counts(db, group_buy_id)

    existing = (
        db.query(GroupBuyCommit)
        .filter(
            GroupBuyCommit.group_buy_id == group_buy_id,
            GroupBuyCommit.user_id == current_user.id,
        )
        .first()
    )
    if existing:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_already_joined", "אתם כבר בקבוצת הרכישה הזאת"
            ),
        )
    capacity.refuse_unless_room(gb, current_count, current_units, 1, data.quantity)
    capacity.refuse_many_changes(gb, current_user)  # MEH-4900
    # MEH-3592: a waitlisted visitor who joins leaves the waitlist.
    capacity.drop_from_waitlist(db, group_buy_id, current_user.id)

    # MEH-1651: `phone` is no longer collected or written. Nothing ever read
    # the column, and after the funded notification the participant is reached
    # by email anyway. The column itself stays until the post-launch DROP
    # (Expand-Contract, ADR-007 — Sapir-only).
    commit = GroupBuyCommit(
        group_buy_id=group_buy_id,
        user_id=current_user.id,
        quantity=data.quantity,
        note=data.note,  # MEH-4467
        # MEH-3735: unique within the group (UNIQUE + the row lock above).
        pickup_code=no_show.new_code(no_show.codes_in_use(db, group_buy_id)),
        # MEH-3897: the join keeps how it is paid as of now.
        prepay_timing=reservation_timing(
            gb.producer.payment_info if gb.producer else None
        ),
    )
    db.add(commit)
    # Flush so the just-added commit is visible to the participant-email query
    # in _maybe_notify_funded — without it the joining participant would be
    # missing from the notification that their own join triggered.
    db.flush()

    # Auto-fund when min_participants reached
    new_count = current_count + 1
    if was_funded:
        if gb.funded_notified_at is None:
            # MEH-4802: opened by off-site people alone, so nobody was told
            # then. She is told now, and a later drop below the goal must
            # reach her (notify_below_goal reads this stamp).
            gb.funded_notified_at = utc_now()
        _notify_late_joiner(db, gb, current_user, background_tasks)
        capacity.tell_owner_of_late_join(db, gb, background_tasks)  # MEH-3592
    elif capacity.at_goal(gb, new_count):  # MEH-4802: off-site people count
        # MEH-4467: a flap back over the goal is the business's mail too (its
        # own wording, group_buy_goal_flap). Its late-join mail (MEH-3592) is
        # for a group that stayed funded.
        move(gb, "funded")
        _maybe_notify_funded(gb, db, background_tasks)
    else:
        joined = capacity.all_people(gb, new_count)
        _confirm_join(db, gb, current_user, commit, joined, background_tasks)

    db.commit()
    db.refresh(commit)
    return {"detail": "ההצטרפות נקלטה", "status": gb.status, "commits_count": new_count}


@router.delete("/{group_buy_id}/commit", status_code=200, response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def cancel_commit(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3311 added background_tasks
    request: Request,  # required by slowapi (MEH-3022)
    group_buy_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-2436: lock the row like /commit and the owner's status change do.
    # Unlocked, a leave that read "funded" could write "open" over an owner's
    # cancel or fulfil committed in between, reopening a closed group buy.
    gb = group_or_404(db, group_buy_id, lock=True)
    # MEH-2436: the owner can now close a group buy before its deadline; after
    # that, the list of who took part is a record, not something to edit.
    if gb.status not in GROUP_BUY_LIVE_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("group_buy_closed", "קבוצת הרכישה כבר נסגרה"),
        )
    if gb.deadline < utc_now():
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_cancel_after_deadline",
                "המועד האחרון לביטול עבר, ולכן אי אפשר לבטל.",
            ),
        )

    commit = (
        db.query(GroupBuyCommit)
        .filter(
            GroupBuyCommit.group_buy_id == group_buy_id,
            GroupBuyCommit.user_id == current_user.id,
        )
        .first()
    )
    if not commit:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_join_not_found", "לא נמצאה הצטרפות"),
        )

    # MEH-3592: in the last 24 h a leave may not take a funded group below
    # its goal (Kickstarter's rule).
    people, _units = capacity.counts(db, group_buy_id)
    capacity.refuse_last_call_drop(gb, people - 1)

    refund = group_buy_leave_mails(db, gb, commit)  # MEH-3897, read before the delete
    paid = member_may_have_paid(gb, commit)
    db.delete(commit)
    db.refresh(gb)
    # Revert to open if we drop below min_participants
    remaining = len(gb.commits) - 1
    if gb.status == "funded" and not capacity.at_goal(gb, remaining):
        move(gb, "open")
        # DO NOT clear gb.funded_notified_at here (MEH-1651) — the status is
        #        allowed to flap, the notification is not. Clearing it re-arms
        #        the send, so re-crossing the threshold would re-spam every
        #        participant. The latch is deliberately one-way.
        # MEH-3311: those who stayed are told once (its own one-way stamp);
        # the business every time (MEH-4467).
        notify_below_goal(db, gb, background_tasks, current_user.id)
    db.flush()
    capacity.offer_freed_place(db, gb, background_tasks)  # MEH-3592
    if not refund:  # MEH-4467: one email to the business, not two
        tell_units_changed(db, gb, background_tasks)
    db.commit()
    queue_mails(background_tasks, refund)
    if current_user.email and current_user.email_verified:  # MEH-4467
        background_tasks.add_task(
            send_group_left,
            CustomerEmail(current_user.email, current_user.locale),
            str(gb.title),
            str(gb.producer.name if gb.producer else ""),
            str(gb.producer_id),
            may_have_paid=paid,
            test_cause=bool(gb.producer and gb.producer.is_test),
        )
    # MEH-4821: the page says it too, not only her email.
    return {"detail": "ההצטרפות בוטלה", "refund_note": paid}


@router.post("", status_code=201, response_model=None)
@limiter.limit("10/hour")  # MEH-3022
def create_group_buy(
    request: Request,  # required by slowapi (MEH-3022)
    data: GroupBuyCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    producer = (
        db.query(Producer).filter(Producer.id == current_user.producer_id).first()
    )
    if not producer:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_owner_not_found", "בעל עסק לא נמצא"),
        )
    once = create_once.look(
        request, db, GroupBuy, producer.id, GroupBuy.status != "cancelled"
    )
    gb = once.saved
    if gb is None:
        with once.naming(db):
            gb = create_group_buy_for(
                db,
                producer,
                data,
                actor=current_user,
                background_tasks=background_tasks,
            )
    return {"id": str(gb.id), "detail": "קבוצת הרכישה נוצרה בהצלחה"}


@router.patch("/{group_buy_id}/status", response_model=GroupBuyStatusOut)
@limiter.limit("30/minute")
def update_group_buy_status(  # noqa: PLR0913 — all 6 args are FastAPI-injected (slowapi request, path id, body, BackgroundTasks, auth dep, db dep); MEH-2449 added the cancel-email hop
    request: Request,
    group_buy_id: UUID,
    data: GroupBuyStatusUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Any:
    # Owner-only. An admin changes status through the admin route, so this
    # table is the one path a business has, and there is no second unchecked
    # one here. Same role and email gates, in the same order, as creating a
    # group buy. Unlike create, a business that is no longer approved may still
    # close what it opened: its participants are better off with that.
    require_verified_producer(require_producer(current_user))

    # Lock the row: a participant joining in the same instant can flip
    # open → funded, and the transition check must see the status it writes over.
    gb = group_or_404(db, group_buy_id, lock=True)
    # IDOR (security.md): the group buy must belong to the caller's business.
    # A producer user with no business owns nothing.
    if current_user.producer_id is None or gb.producer_id != current_user.producer_id:
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "group_buy_forbidden", "אין הרשאה לשנות קבוצת רכישה זו"
            ),
        )
    # MEH-2489: checked under the row lock, after the ownership check (a
    # stranger learns nothing about the row's state). Same 409 and wording as
    # a refused transition: either way the dashboard reloads and shows the
    # state the server holds. The concrete case: she opened «ביטול» on an open
    # group, a last participant joined meanwhile, and without this the cancel
    # went through on a funded group whose double confirm she never saw.
    change_group_buy_status(
        db,
        gb,
        data.status,
        data.expected_status,
        by="owner",
        actor_id=current_user.id,  # type: ignore[arg-type]
        background_tasks=background_tasks,
    )
    return {"detail": "סטטוס עודכן", "status": gb.status}


@admin_router.get("", response_model=list[GroupBuyDetail])
def admin_list_group_buys(
    status: str | None = Query(None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> list[GroupBuyDetail] | list[dict[str, Any]]:
    # MEH-0000: same per-row lazy loads as the public list above, and this one
    # is unbounded — the admin sees every group buy, not one business's open
    # ones.
    q = db.query(GroupBuy).options(
        selectinload(GroupBuy.commits), selectinload(GroupBuy.producer)
    )
    if status:
        q = q.filter(GroupBuy.status == status)
    items = q.order_by(GroupBuy.created_at.desc()).all()
    return [_enrich(gb) for gb in items]


@admin_router.patch("/{group_buy_id}/status", response_model=None)
def admin_update_status(  # noqa: PLR0913 — FastAPI-injected args (path, 2 queries, BackgroundTasks, auth, db)
    group_buy_id: UUID,
    status: str,
    background_tasks: BackgroundTasks,
    expected_status: str | None = Query(None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-2866: the owner route's rules, from the admin's side — the same
    # transition table, the row lock, expected_status, and the same cancel
    # email to every participant. `status` stays a query param (the admin
    # page sends it that way); expected_status is optional for the same reason.
    allowed = set(get_args(GroupBuyStatus))
    if status not in allowed:
        # MEH-1943: the allowed set goes to params, never into the message.
        raise HTTPException(
            status_code=400,
            detail={
                "code": "invalid_group_buy_status",
                "message": "סטטוס לא תקין",
                "params": {"allowed": sorted(allowed)},
            },
        )
    gb = group_or_404(db, group_buy_id, lock=True)
    change_group_buy_status(
        db,
        gb,
        status,
        expected_status,
        by="admin",
        actor_id=admin.id,  # type: ignore[arg-type]
        background_tasks=background_tasks,
    )
    return {"detail": "סטטוס עודכן", "status": gb.status}
