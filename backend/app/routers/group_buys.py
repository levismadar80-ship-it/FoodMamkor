"""MEH-52: Group buy endpoints — commit counter + price unlock."""

from datetime import datetime
from typing import Any, cast
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Query as OrmQuery
from sqlalchemy.orm import selectinload, Session

from app.market import MARKET  # MEH-4443
from app.limits import enforce_cap
from app.auth import (
    get_current_user,
    get_current_user_optional,
    require_admin,
    require_producer,
    require_verified_producer,
)
from app.database import get_db
from app.models.models import GroupBuy, GroupBuyCommit, Producer, User
from app.rate_limit import limiter
from app.services import approved_edit_moderation  # MEH-4184
from app.services import billing_ledger  # MEH-3179
from app.services import capabilities  # MEH-3180
from app.schemas.schemas import (
    GroupBuyCommitRequest,
    GroupBuyCreate,
    GroupBuyDetail,
    GroupBuyOut,
    GroupBuyStatusOut,
    GroupBuyStatusUpdate,
)
from app.schemas.group_buy_counts import GroupBuyStatusCountsOut
from app.schemas.payment_link import reservation_timing  # MEH-3897
from app.services import group_buy_pricing as pricing  # MEH-4416
from app.services.prepay_refunds import (  # MEH-3897
    Mail,
    group_buy_cancel_mails,
    group_buy_leave_mails,
    group_payers,
    member_may_have_paid,
    queue_mails,
)
from app.services.group_buy_goal_flap import notify_back_at_goal, notify_below_goal
from app.services.group_buy_notifications import (
    notify_participant_joined,
    send_cancelled_notifications,
    send_funded_notifications,
)
from app.services import indexnow  # MEH-2852
from app.services.order_access import OrderAccess, require_hand_over_access  # MEH-4461
from app.services import group_buy_capacity as capacity  # MEH-3592
from app.services import group_buy_no_show as no_show  # MEH-3735
from app.services.listing_delivery_filters import _city_matches  # MEH-2602
from app.services.producer_listing import is_business
from app.services.group_buy_pickup_text import (
    is_delivery_only,
    pickup_lines,
)  # MEH-3597
from app.services.group_buy_pickup_place import (  # MEH-3610
    location_out,
    own_location,
    place_line,
)
from app.services.producer_images import first_image  # MEH-3894
from app.utils.clock import utc_now
from app.api_errors import api_error_detail

router = APIRouter(prefix="/group-buys", tags=["group-buys"])
admin_router = APIRouter(prefix="/admin/group-buys", tags=["admin-group-buys"])
# MEH-2437: the business's own list lives under /producers/me, beside
# /producers/me/recipes, so it needs a router without the /group-buys prefix.
me_router = APIRouter(tags=["group-buys"])


def _enrich(gb: GroupBuy, current_user: User | None = None) -> dict[str, Any]:
    commits_count = len(gb.commits)
    base = {
        "id": gb.id,
        "producer_id": gb.producer_id,
        "producer_name": gb.producer.name if gb.producer else None,
        # MEH-2544: the card / page photo — the business's first image, the
        # same pick as ProducerCard (images[0]). Read-only; a group buy has
        # no image of its own.
        # MEH-3894: the shared pick skips a blank first entry.
        "producer_image_url": first_image(gb.producer.images) if gb.producer else None,
        "title": gb.title,
        "description": gb.description,
        "product_name": gb.product_name,
        "unit": gb.unit,
        "price_per_unit_regular": gb.price_per_unit_regular,
        "price_per_unit_group": gb.price_per_unit_group,
        "min_participants": gb.min_participants,
        "max_participants": gb.max_participants,
        "deadline": gb.deadline,
        "city": gb.city,
        "fulfillment_note": gb.fulfillment_note,
        "pickup_note": gb.pickup_note,
        "delivery_note": gb.delivery_note,
        "pickup_starts_at": gb.pickup_starts_at,  # MEH-3597
        "pickup_ends_at": gb.pickup_ends_at,
        "allergens": gb.allergens,  # MEH-3610
        # A delivery-only group has no pickup place, even if one was saved.
        "pickup_location": None
        if _delivery_only(gb)
        else location_out(gb.pickup_location),
        "status": gb.status,
        # Cancelled at or after the deadline = it ran out of time; an earlier
        # cancel was somebody's decision (the page words the two differently).
        "missed_deadline": bool(
            gb.status == "cancelled" and gb.updated_at and gb.updated_at >= gb.deadline
        ),
        "commits_count": commits_count,
        "outside_participants": gb.outside_participants or 0,  # MEH-4802
        # MEH-3592: caps beyond people. units_left is a number, never a roster.
        "max_units": gb.max_units,
        "joins_closed": gb.joins_closed_at is not None,
        "units_left": capacity.units_left(gb, sum(c.quantity or 0 for c in gb.commits)),
        "created_at": gb.created_at,
    }
    # slk item 2 (MEH-4416): tiers, the price now, the next tier, and whether
    # the payment link may show (server-side, so a stale client cannot open it).
    units = pricing.committed_units(gb.commits)
    tiers = pricing.tiers_of(gb)
    base["price_tiers"] = [{"min_units": u, "price": p} for u, p in tiers] or None
    base["final_price_per_unit"] = gb.final_price_per_unit
    bulk = pricing.reachable_bulk(gb)
    base["bulk_min_units"] = bulk[0] if bulk else None
    base["bulk_price_per_unit"] = bulk[1] if bulk else None
    base["current_unit_price"] = pricing.group_buy_unit_price(gb, units)
    base["next_tier"] = pricing.next_tier(gb, units)
    base["payment_open"] = pricing.payment_open(gb)
    if current_user:
        commit = next((c for c in gb.commits if c.user_id == current_user.id), None)
        base["user_committed"] = commit is not None
        base["user_commit"] = commit
        base["user_waitlisted"] = capacity.is_waitlisted(gb, current_user.id)
        base["refund_note"] = bool(
            commit and gb.status == "cancelled" and member_may_have_paid(gb, commit)
        )
    else:
        base["user_committed"] = False
        base["user_commit"] = None
        base["user_waitlisted"] = False
    return base


def _public_group_buys(db: Session) -> OrmQuery[GroupBuy]:
    """The ONE definition of "this group buy is public" (MEH-2484).

    LOCK (בתי עסק מאושרים בלבד): a group buy reaches the public only while its
    business is a live business — ``producer_listing.is_business()``, i.e.
    approved and ``kind='producer'``. Creation already required a verified
    business, but a business rejected or suspended AFTER opening a group buy
    left it in the public list, on its page, and (since MEH-2478) in the
    sitemap with a ``seller.url`` that 404s.

    Three callers: the public list, the detail route's stranger branch and the
    join. DO NOT re-express the predicate inline in a route — same reasoning as
    ``experiences._publicly_visible_query`` (MEH-1749 / MEH-1740): a second
    copy drifts and the surface leaks.
    """
    return (
        db.query(GroupBuy)
        .join(Producer, GroupBuy.producer_id == Producer.id)
        .filter(is_business())
    )


def _is_public(db: Session, group_buy_id: UUID) -> bool:
    return (
        _public_group_buys(db).filter(GroupBuy.id == group_buy_id).first() is not None
    )


# MEH-3128: the three tabs /group-buys shows (GroupBuysClient.jsx chips).
PUBLIC_STATUS_TABS = ("open", "funded", "fulfilled")


@router.get("", response_model=list[GroupBuyOut])
@limiter.limit("120/minute")
def list_group_buys(
    request: Request,
    city: str | None = Query(None),
    status: str = Query("open"),
    # MEH-2602: the business page lists that business's own open group buys.
    producer_id: UUID | None = Query(None),
    db: Session = Depends(get_db),
) -> list[GroupBuyOut] | list[dict[str, Any]]:
    q = _status_tab_query(db, status, city)
    if producer_id:
        q = q.filter(GroupBuy.producer_id == producer_id)
    # MEH-0000: _enrich reads len(gb.commits) and gb.producer.{name,images} for
    # EVERY row (:50, :54, :58), and both are lazy="select". Without these two
    # options the list cost 1 + N queries. The .join(Producer) in
    # _public_group_buys does NOT populate gb.producer — it filters; only
    # contains_eager or selectinload populates.
    #
    # The owner route (:185) has carried exactly these two options since it was
    # written. The public list never did. That asymmetry is the whole bug.
    #
    # Deliberately here and NOT inside _status_tab_query: the /counts route
    # shares that query and only counts rows, so loading commits there would be
    # waste in the other direction.
    items = (
        q.options(
            selectinload(GroupBuy.commits),
            selectinload(GroupBuy.producer),
            selectinload(GroupBuy.pickup_location),  # MEH-3610: _enrich reads it
        )
        .order_by(GroupBuy.deadline.asc())
        .all()
    )
    return [_enrich(gb) for gb in items]


def _status_tab_query(db: Session, status: str, city: str | None) -> OrmQuery[GroupBuy]:
    """The rows one public status tab lists — shared by the list and the
    counts, so a tab's count and its list can never disagree (MEH-3128)."""
    q = _public_group_buys(db).filter(GroupBuy.status == status)  # MEH-2484
    if status == "open":
        # MEH-2540: an open group buy past its deadline stays open until the
        # daily expiry job closes it (MEH-3287, services/group_buy_expiry.py),
        # so between the deadline and that run the «פתוחות» tab would list it
        # next to a join button the commit route refuses. The list only — its
        # page still resolves for a shared link and says the deadline passed.
        q = q.filter(GroupBuy.deadline >= utc_now())
    if city:
        q = q.filter(_city_matches(GroupBuy.city, city))
    return q


# DO NOT move this below `/{group_buy_id}` — FastAPI matches in declaration
# order, and "counts" would then fail UUID parsing (same trap as
# experiences.py /count).
@router.get("/counts", response_model=GroupBuyStatusCountsOut)
@limiter.limit("60/minute")
def count_group_buys_by_status(
    request: Request,
    city: str | None = Query(None, max_length=100),
    db: Session = Depends(get_db),
) -> GroupBuyStatusCountsOut:
    """MEH-3128: how many group buys each status tab would list, so the page
    hides a tab that would open on an empty state. Numbers only."""
    return GroupBuyStatusCountsOut(
        **{s: _status_tab_query(db, s, city).count() for s in PUBLIC_STATUS_TABS}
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
    ]


@router.get("/{group_buy_id}", response_model=GroupBuyDetail)
@limiter.limit("120/minute")
def get_group_buy(
    request: Request,
    group_buy_id: UUID,
    db: Session = Depends(get_db),
    current_user: User | None = Depends(get_current_user_optional),
) -> GroupBuyDetail | dict[str, Any]:
    gb = db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).first()
    if not gb:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    # MEH-2484: a stranger gets the SAME 404 when the business is not public,
    # so the row's existence does not leak. Owner and admin still see it.
    is_owner = bool(
        current_user
        and current_user.producer_id
        and current_user.producer_id == gb.producer_id
    )
    is_admin = bool(current_user and current_user.role == "admin")
    if not (is_owner or is_admin) and not _is_public(db, gb.id):  # type: ignore[arg-type]
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    return _enrich(gb, current_user)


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
        email
        for (email,) in db.query(User.email)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .all()
    ]
    if not participant_emails:
        # MEH-4802: the business's own off-site number opened the price and
        # nobody joined here yet. No one to tell, and the one-time email must
        # wait for them (the number may also be a typo).
        return
    # .first(), not .scalar(): no DB constraint stops two User rows from
    # sharing a producer_id, and .scalar() raises MultipleResultsFound on a
    # second match — which would 500 the commit itself, since this runs before
    # db.commit(), not inside the background task's try/except. Matches the
    # defensive convention already used for this exact query shape elsewhere
    # (admin.py:522,566,632).
    owner_row = db.query(User.email).filter(User.producer_id == gb.producer_id).first()
    owner_email = owner_row[0] if owner_row else None

    # MEH-1454: naive datetime. sa.DateTime() is naive and this module uses
    # utc_now() throughout — an aware value here breaks comparisons.
    gb.funded_notified_at = utc_now()

    background_tasks.add_task(
        send_funded_notifications,
        owner_email,
        participant_emails,
        gb.title,
        gb.producer.name if gb.producer else "",
        str(gb.id),
        str(gb.producer_id),
        # MEH-2952: a test business's group buy mails nobody.
        test_cause=bool(gb.producer and gb.producer.is_test),
        pickup=_pickup_text(gb),  # MEH-3597
        joined=capacity.all_people(gb, len(participant_emails)),  # MEH-4802
    )


def _delivery_only(gb: GroupBuy) -> bool:
    return is_delivery_only(gb.pickup_note, gb.delivery_note, gb.fulfillment_note)  # type: ignore[arg-type]


def _pickup_text(gb: GroupBuy) -> str:
    # MEH-3610: the branch first, then the time and the notes. A
    # delivery-only group names no branch (same rule as the page).
    place = "" if _delivery_only(gb) else place_line(gb.pickup_location)
    return place + pickup_lines(
        gb.pickup_starts_at,  # type: ignore[arg-type]
        gb.pickup_ends_at,  # type: ignore[arg-type]
        gb.pickup_note,  # type: ignore[arg-type]
        gb.delivery_note,  # type: ignore[arg-type]
    )


def _notify_late_joiner(
    gb: GroupBuy, user: User, background_tasks: BackgroundTasks
) -> None:
    """MEH-3289: a join to an already-funded group gets the existing funded
    email, to her alone. The group-wide send is latched (funded_notified_at,
    MEH-1651) and never fires again, so without this she would never get the
    «how to arrange your order» email the others got."""
    if not user.email:
        return
    background_tasks.add_task(
        send_funded_notifications,
        None,
        [str(user.email)],
        str(gb.title),
        gb.producer.name if gb.producer else "",
        str(gb.id),
        str(gb.producer_id),
        test_cause=bool(gb.producer and gb.producer.is_test),  # MEH-2952
        pickup=_pickup_text(gb),  # MEH-3597
        late_joiner=True,
    )


def _confirm_join(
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
        str(user.email),
        str(gb.title),
        int(commit.quantity),
        joined,
        int(gb.min_participants),
        cast(datetime, gb.deadline),
        str(gb.id),
        # MEH-2952: a test joiner sends nothing. A test business's group is
        # not public (404 above), so no real join reaches here for one.
        test_cause=bool(user.is_test),
    )


@router.post("/{group_buy_id}/commit", status_code=201, response_model=None)
@limiter.limit("20/minute")  # MEH-3022
def commit_to_group_buy(  # noqa: PLR0913 — all args are FastAPI-injected; MEH-3022 added the slowapi request
    request: Request,  # required by slowapi (MEH-3022)
    group_buy_id: UUID,
    data: GroupBuyCommitRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    # MEH-773: lock the group_buy row so concurrent commits serialize.
    # Without the lock two requests can both read commits < max_participants
    # and both insert, overshooting capacity (no unique constraint guards it).
    gb = (
        db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).with_for_update().first()
    )
    # MEH-2484: a group buy whose page is 404 cannot be joined via a held link.
    if not gb or not _is_public(db, gb.id):  # type: ignore[arg-type]
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    # MEH-3289: a funded group keeps taking joins until full or past deadline.
    was_funded = gb.status == "funded"
    if gb.status not in ("open", "funded"):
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
                "group_buy_already_joined", "ההצטרפות לקבוצת הרכישה הזאת כבר קיימת"
            ),
        )
    capacity.refuse_unless_room(gb, current_count, current_units, 1, data.quantity)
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
        _notify_late_joiner(gb, current_user, background_tasks)
        capacity.tell_owner_of_late_join(db, gb, background_tasks)  # MEH-3592
    elif capacity.at_goal(gb, new_count):  # MEH-4802: off-site people count
        # MEH-4467: a flap back over the goal is the business's mail too (its
        # own wording, group_buy_goal_flap). Its late-join mail (MEH-3592) is
        # for a group that stayed funded.
        gb.status = "funded"  # type: ignore[assignment]
        _maybe_notify_funded(gb, db, background_tasks)
    else:
        joined = capacity.all_people(gb, new_count)
        _confirm_join(gb, current_user, commit, joined, background_tasks)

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
    gb = (
        db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).with_for_update().first()
    )
    if not gb:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    # MEH-2436: the owner can now close a group buy before its deadline; after
    # that, the list of who took part is a record, not something to edit.
    if gb.status not in ("open", "funded"):
        raise HTTPException(
            status_code=400,
            detail=api_error_detail("group_buy_closed", "קבוצת הרכישה כבר נסגרה"),
        )
    if gb.deadline < utc_now():
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_cancel_after_deadline", "לא ניתן לבטל לאחר המועד האחרון"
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
    db.delete(commit)
    db.refresh(gb)
    # Revert to open if we drop below min_participants
    remaining = len(gb.commits) - 1
    if gb.status == "funded" and not capacity.at_goal(gb, remaining):
        gb.status = "open"  # type: ignore[assignment]
        # DO NOT clear gb.funded_notified_at here (MEH-1651) — the status is
        #        allowed to flap, the notification is not. Clearing it re-arms
        #        the send, so re-crossing the threshold would re-spam every
        #        participant. The latch is deliberately one-way.
        # MEH-3311: those who stayed are told once (its own one-way stamp);
        # the business every time (MEH-4467).
        notify_below_goal(db, gb, background_tasks, current_user.id)
    db.flush()
    capacity.offer_freed_place(db, gb, background_tasks)  # MEH-3592
    db.commit()
    queue_mails(background_tasks, refund)
    return {"detail": "ההצטרפות בוטלה"}


def create_group_buy_for(
    db: Session,
    producer: Producer,
    data: GroupBuyCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
) -> GroupBuy:
    """Open a group buy for `producer`. MEH-2109: the ONE create path, for the
    owner's POST /group-buys and her MCP tool (services/mcp_owner_group_buys.py),
    so every rule below holds for both. `actor` is who pressed save; the caller
    has already decided she may write for `producer`."""
    if producer.status != "approved":
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "group_buy_approved_business_only",
                "רק בעלי עסק מאושרים יכולים לפתוח קבוצת רכישה",
            ),
        )
    # MEH-2459: a group buy is selling, and an organizer sells nothing
    # (ADR-036). Same 403 shape as the status gate above; the public
    # GET /group-buys serializes producer_name, so this is the one place an
    # organizer could otherwise surface as a seller.
    if producer.kind != "producer":
        raise HTTPException(
            status_code=403,
            detail=api_error_detail(
                "group_buy_organizer_not_allowed",
                "מארגן שווקים ואירועים לא יכול לפתוח קבוצת רכישה",
            ),
        )
    # MEH-3180: a paid tool. Open to everyone while billing is off.
    capabilities.require_paid_tool(db, producer.id, "group_buy")

    # MEH-3022: cap on group buys still running (open or funded).
    enforce_cap(
        db.query(GroupBuy)
        .filter(
            GroupBuy.producer_id == producer.id,
            GroupBuy.status.in_(("open", "funded")),
        )
        .count(),
        "group_buys",
    )

    if data.price_per_unit_group >= data.price_per_unit_regular:
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_price_not_below_regular",
                "מחיר קבוצתי חייב להיות נמוך מהמחיר הרגיל",
            ),
        )
    if data.deadline <= utc_now():
        raise HTTPException(
            status_code=400,
            detail=api_error_detail(
                "group_buy_deadline_must_be_future", "המועד האחרון חייב להיות בעתיד"
            ),
        )
    # MEH-4184: the AI text check, same as a product (422 on REJECTED).
    approved_edit_moderation.check_item(
        background_tasks,
        producer,
        None,
        data.model_dump(),
        "group_buy",
        bool(producer.is_test or getattr(actor, "is_test", False)),
    )

    gb = GroupBuy(
        producer_id=producer.id,
        title=data.title,
        description=data.description,
        product_name=data.product_name,
        unit=data.unit,
        price_per_unit_regular=data.price_per_unit_regular,
        price_per_unit_group=data.price_per_unit_group,
        min_participants=data.min_participants,
        max_participants=data.max_participants,
        max_units=data.max_units,  # MEH-3592
        deadline=data.deadline,
        city=data.city or producer.city,
        fulfillment_note=data.fulfillment_note,
        pickup_note=data.pickup_note,
        delivery_note=data.delivery_note,
        pickup_starts_at=data.pickup_starts_at,  # MEH-3597
        pickup_ends_at=data.pickup_ends_at,
        allergens=data.allergens,  # MEH-3610
        pickup_location_id=own_location(db, producer.id, data.pickup_location_id),
        # slk item 2 (MEH-4416): validated in GroupBuyCreate; price as a
        # string so JSONB keeps the two decimal places exactly.
        price_tiers=[
            {"min_units": t.min_units, "price": str(t.price)} for t in data.price_tiers
        ]
        if data.price_tiers
        else None,
        # MEH-4439: validated in GroupBuyCreate._bulk_price_whole.
        bulk_min_units=data.bulk_min_units,
        bulk_price_per_unit=data.bulk_price_per_unit,
        status="open",
    )
    db.add(gb)
    db.commit()
    db.refresh(gb)

    # MEH-2828: tell the people who saved this business (and kept the new
    # toggle on) that it opened a group buy. Fired here only — on create, with
    # the row committed and open — never on edit, funded or cancel. Same
    # fan-out, channels and 24h cap as the other four alert types.
    from app.routers.alerts import AlertContent, fire_alerts

    background_tasks.add_task(
        fire_alerts,
        db,
        producer.id,  # type: ignore[arg-type]
        "new_group_buy",
        AlertContent(
            title=f"קבוצת רכישה חדשה: {gb.title}",
            body=(
                f"{producer.name}: {format_price(gb.price_per_unit_group)} "  # type: ignore[arg-type]
                f"במקום {format_price(gb.price_per_unit_regular)}"  # type: ignore[arg-type]
            ),
            url=f"/group-buys/{gb.id}",
        ),
    )
    # MEH-2852: a new public page — only from a live business (is_business).
    if indexnow.is_public_business(producer):
        indexnow.schedule(background_tasks, indexnow.group_buy_urls(gb.id))
    return gb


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
    gb = create_group_buy_for(
        db, producer, data, actor=current_user, background_tasks=background_tasks
    )
    return {"id": str(gb.id), "detail": "קבוצת הרכישה נוצרה בהצלחה"}


def format_price(amount: Decimal | float | int) -> str:
    """A price as the site writes it (frontend/lib/utils.js formatPrice):
    thousands separators, at most 2 decimals with trailing zeros dropped, and
    the shekel sign right after the number — «45₪», «1,250₪», «12.5₪»."""
    text = f"{Decimal(str(amount)).quantize(Decimal('0.01')):,.2f}"
    return f"{text.rstrip('0').rstrip('.')}{MARKET.currency_symbol}"


# MEH-2436: what the business may do to its own group buy. Anything not listed
# is a 409 — cancelled and fulfilled are final. Since MEH-2866 they are final
# for an admin too: PATCH /admin/group-buys/{id}/status uses this same table.
# "open → cancelled" covers both "cancel" before the deadline and "close" after
# it: the row looks the same either way. An open group buy past its deadline
# is closed by the daily job in services/group_buy_expiry.py (MEH-3287).
OWNER_TRANSITIONS = frozenset(
    {
        ("open", "cancelled"),
        ("funded", "fulfilled"),
        ("funded", "cancelled"),
    }
)
# MEH-2866 (Sapir 10/11, state-machine audit B): an admin moves a group buy by
# exactly the same table. The admin route used to accept any of the four
# statuses with no lock and no email, so a cancelled group could be reopened
# after its participants were told it was cancelled. One table, two names.
ADMIN_TRANSITIONS = OWNER_TRANSITIONS
_REFUSED_TRANSITION = "אי אפשר לשנות את קבוצת הרכישה למצב הזה"


def _refuse_unless_allowed(
    gb: GroupBuy, new_status: str, expected_status: str | None, table: Any
) -> None:
    """Under the row lock: the state the caller saw, then the transition table.

    Same 409 and wording for both (MEH-2489): either way the screen reloads
    and shows the state the server holds.
    """
    if expected_status is not None and gb.status != expected_status:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "group_buy_status_change_refused", _REFUSED_TRANSITION
            ),
        )
    if (gb.status, new_status) not in table:
        raise HTTPException(
            status_code=409,
            detail=api_error_detail(
                "group_buy_status_change_refused", _REFUSED_TRANSITION
            ),
        )


def _cancel_recipients(db: Session, gb: GroupBuy, actor_id: UUID) -> list[str]:
    """Every participant's email, resolved while the session is open.

    The actor is left out: she cancelled it, so she is not told that the
    business cancelled it (an owner who joined her own group; an admin who
    joined one).
    """
    return [
        email
        for (email,) in db.query(User.email)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .filter(User.id != actor_id)
        .all()
    ]


def change_group_buy_status(
    db: Session,
    gb: GroupBuy,
    data: GroupBuyStatusUpdate,
    *,
    actor_id: UUID,
    background_tasks: BackgroundTasks,
) -> None:
    """Move an owner's group buy by OWNER_TRANSITIONS, with its emails.
    MEH-2109: the ONE owner path, for PATCH /group-buys/{id}/status and her
    MCP tool. The caller holds the row lock and has checked ownership."""
    _refuse_unless_allowed(gb, data.status, data.expected_status, OWNER_TRANSITIONS)

    # MEH-2435 chunk 4: tell every participant the group was cancelled.
    # Recipients are resolved here, while the session is open; the background
    # task gets plain strings (as in _maybe_notify_funded). Sent once by
    # construction: cancelled is final in OWNER_TRANSITIONS and this check ran
    # under the row lock, so a repeat cancel is a 409 above and never gets here.
    # An admin's cancel (admin route) sends the same email since MEH-2866.
    participant_emails: list[str] = []
    refund: list[Mail] = []
    payers: list[str] = []
    if data.status == "cancelled":
        participant_emails = _cancel_recipients(db, gb, actor_id)
        refund = group_buy_cancel_mails(db, gb, "owner")  # MEH-3897
        payers = group_payers(db, gb)

    title = gb.title
    producer_name = gb.producer.name if gb.producer else ""
    producer_is_test = bool(gb.producer and gb.producer.is_test)  # MEH-2952
    is_public = indexnow.is_public_business(gb.producer)  # MEH-2852

    gb.status = data.status  # type: ignore[assignment]
    if data.status == "fulfilled":  # MEH-3179: each participant's order counts
        billing_ledger.record_group_buy_fulfilled(db, gb, gb.commits)
    else:  # MEH-3180: it may have been counted while nobody had marked it
        billing_ledger.take_back_group_buy(db, gb.commits)
    db.commit()
    # MEH-2852: cancelled / fulfilled — the public page changed.
    if is_public:
        indexnow.schedule(background_tasks, indexnow.group_buy_urls(gb.id))

    queue_mails(background_tasks, refund)
    if participant_emails:
        background_tasks.add_task(
            send_cancelled_notifications,
            participant_emails,
            title,  # type: ignore[arg-type]
            producer_name,
            str(gb.id),
            test_cause=producer_is_test,
            payers=payers,
        )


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
    gb = (
        db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).with_for_update().first()
    )
    if not gb:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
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
        data,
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
    allowed = {"open", "funded", "cancelled", "fulfilled"}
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
    gb = (
        db.query(GroupBuy).filter(GroupBuy.id == group_buy_id).with_for_update().first()
    )
    if not gb:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("group_buy_not_found", "קבוצת הרכישה לא נמצאה"),
        )
    _refuse_unless_allowed(gb, status, expected_status, ADMIN_TRANSITIONS)

    participant_emails: list[str] = []
    refund: list[Mail] = []
    payers: list[str] = []
    if status == "cancelled":
        participant_emails = _cancel_recipients(db, gb, admin.id)  # type: ignore[arg-type]
        refund = group_buy_cancel_mails(db, gb, "admin")  # MEH-3897
        payers = group_payers(db, gb)
    title = gb.title
    producer_name = gb.producer.name if gb.producer else ""
    producer_is_test = bool(gb.producer and gb.producer.is_test)  # MEH-2952
    is_public = indexnow.is_public_business(gb.producer)  # MEH-2852

    gb.status = status  # type: ignore[assignment]
    if status == "fulfilled":  # MEH-3179
        billing_ledger.record_group_buy_fulfilled(db, gb, gb.commits)
    else:  # MEH-3180: it may have been counted while nobody had marked it
        billing_ledger.take_back_group_buy(db, gb.commits)
    db.commit()
    if is_public:
        indexnow.schedule(background_tasks, indexnow.group_buy_urls(gb.id))
    queue_mails(background_tasks, refund)
    if participant_emails:
        background_tasks.add_task(
            send_cancelled_notifications,
            participant_emails,
            title,  # type: ignore[arg-type]
            producer_name,
            str(group_buy_id),
            test_cause=producer_is_test,
            payers=payers,
        )
    return {"detail": "סטטוס עודכן", "status": gb.status}
