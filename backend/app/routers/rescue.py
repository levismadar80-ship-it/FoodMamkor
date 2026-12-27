"""
Module:   rescue
Purpose:  The rescue-bags pilot API — a business publishes today's or
          tomorrow's bags (MEH-3702), a
          buyer reserves one and gets a 4-digit code, the business marks it
          handed or not-collected, and two no-shows in 30 days stop the buyer
          reserving again.
Touches:  DB tables rescue_offers / rescue_orders / rescue_reviews /
          rescue_typical_items and `users.rescue_no_show_count` +
          `users.rescue_block_cleared_at`. Outbound: EMAIL to the buyer,
          queued after the commit and fail-open (services/rescue_emails.py) —
          on a reservation (MEH-2715), on the buyer's own cancel (MEH-2737),
          and when the business cancels the offer (MEH-2738).
          Plus the follower alert on a bag for today (MEH-3117).
Does NOT: take payment. There is none in the pilot: the buyer pays at the
          counter, no endpoint quotes a total to charge and no order row
          records money.
          It sends no rescue-specific WhatsApp and nothing to the business.
          (MEH-3117: the generic favorite alert — push + the approved
          favorite_alert_he_v1 template — does go out to followers when a
          bag for today is published, through alerts.fire_alerts.)
          Not built:
            - the pickup_start digest of codes to the business. `fire_alerts`
              is the wrong mechanism (it fans out to CONSUMERS who opted in
              through FavoriteAlert columns, from inside a request, not on a
              clock), so this needs a scheduler job in the `pending_nudge`
              shape plus an idempotency stamp. MEH-2646 carries the decision.
            - a WhatsApp to buyers when a business cancels a whole offer.
              A business-initiated message needs a Meta-APPROVED template
              (`services/whatsapp.py:279` — send_text only works inside the
              24h window), and no rescue template exists. The email above is
              what tells them instead.
Related:  app/models/models.py (RescueOffer and siblings, the status tuples),
          app/schemas/rescue.py (every request/response shape),
          app/routers/group_buys.py:238-258 (the with_for_update pattern this
          reuses for stock, MEH-773)
          app/services/rescue_notify.py (what is queued after a commit) and
          app/services/rescue_routine_writes.py (the weekly routine), MEH-3537
History:  MEH-2646 (creation, chunk 2/4 of the rescue-bags pilot MEH-2643);
          MEH-3117 (new_rescue favorite alert on create_offer)
          MEH-3537 (email/alert queueing and the routine's rules moved to
          services; the handlers pass the clock and pilot check in)
"""

from datetime import date
from typing import Any
import logging
from uuid import UUID

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    status,
)
from sqlalchemy.orm import Session

from app.api_errors import api_error_detail  # MEH-1943
from app.auth import (
    get_current_user,
    require_admin,
    require_producer,
    require_verified_email,
    require_verified_producer,
)
from app.database import get_db, rollback_or_log
from app.models.models import (
    Producer,
    RescueOffer,
    RescueOrder,
    RescueReview,
    User,
)
from app.rate_limit import limiter, public_read_key
from app.routers.reviews import (  # MEH-4242: one review writer
    bag_review_goes_public,
    review_from_rescue_bag,
)
from app.services import approved_edit_moderation  # MEH-4242
from app.services import capabilities  # MEH-3179 · MEH-3180
from app.services import create_once
from app.schemas.rescue import (
    RescueNoShowStateOut,
    RescueOfferCreate,
    RescueOfferDetailOut,
    RescueOfferOut,
    RescueOfferPublicOut,
    RescueOrderCreate,
    RescueMetricsOut,
    RescueHistoryOut,
    RescueMyOrderOut,
    RescueOrderCreatedOut,
    RescueOrderOut,
    RescueDonatedIn,
    RescueHandedOut,  # MEH-4461
    RescueOwnerHistoryOut,  # MEH-4461
    RescueOwnerOfferOut,
    RescueOwnerOrderOut,
    RescuePaidIn,
    RescueReviewCreate,
    RescueReviewOut,
    RescueTypicalItemsIn,
    RescueTypicalItemsOut,
)
from app.schemas.rescue_schedule import (  # MEH-3703
    RescueScheduleEditIn,
    RescueScheduleRow,
    RescueSkipRangeIn,
)
from app.sentry import capture_background_exception
from app.services.rescue_business_emails import (
    queue_business_refund_email,
    queue_business_release_email,
    queue_business_reservation_email,
)
from app.services.edit_conflict import merge_whole  # MEH-3625
from app.services.producer_me_writes import _lock_producer_updates
from app.services.rescue_notify import (  # MEH-3537
    RescueClock,
    queue_business_cancel_emails,
    queue_cancel_email,
    queue_new_rescue_alert,
    queue_reservation_email,
)
from app.services.rescue_routine_writes import (  # MEH-3537
    RoutineCall,
    clear_schedule,
    mark_skip,
    owned_location,
    routine_bag_to_skip,
    save_schedule,
    schedule_row,
    schedule_rows,
    skip_range_everywhere,
    unskip_day,
)
from app.services.rescue_no_show import (  # MEH-3226
    NO_SHOW_BLOCK_AT,  # noqa: F401 — re-exported for tests/test_rescue.py
    NO_SHOW_WINDOW_DAYS,  # noqa: F401 — re-exported for tests/test_rescue.py
    block_ends_on,
    queue_no_show_email,
)
from app.schemas.seller_details import SellerDetailsOut  # MEH-4467
from app.services.seller_details import (  # MEH-4467
    SellerDetails,
    seller_details,
)
from app.utils.clock import israel_today, utc_now
from app.services.image_ownership import (  # MEH-3247
    assert_own_new_images,
    assert_own_person_photo,
)
from app.services.people_photos import REVIEWS  # MEH-4839
from app.services.rescue_payment import (  # MEH-3897
    paid_open_order_ids,
    queue_paid_refunds,
    set_paid,
)
from app.services.booking_cancellations import tell_bag_allergens_changed  # MEH-4467
from app.services.rescue_writes import (  # MEH-3554
    active_no_shows,
    add_review,
    buyer_cancel,
    cancel_whole_offer,
    clear_block,
    created_order_payload,
    hand_over,
    publish_offer,
    record_donated,
    record_no_show,
    reserve,
    reviewable_order,
    save_typical_items,
)
from app.services.order_access import OrderAccess, require_hand_over_access  # MEH-4461
from app.services.rescue_reads import (  # MEH-3541
    RESERVE_CLOSES_BEFORE_END,  # noqa: F401 — re-exported for tests
    business_offer_history,  # MEH-4461
    business_offers_today,
    business_orders_today,
    city_in_pilot,
    my_reservation_history,
    my_reservations,
    offer_detail,
    pilot_numbers,
    public_offers,
    require_rescue_enabled,
    rescue_cities,
    typical_items,
)

logger = logging.getLogger(__name__)

# RESERVE_CLOSES_BEFORE_END lives in services/rescue_reads.py since MEH-3541
# (the list reads it there); the reserve guard reads it in
# services/rescue_writes.py since MEH-3554, and it is re-exported above.

router = APIRouter(prefix="/rescue", tags=["rescue"])
admin_router = APIRouter(prefix="/admin/rescue", tags=["admin-rescue"])
# The business's own view lives under /producers/me, beside /producers/me/group-buys
# (MEH-2437), so it needs a router without the /rescue prefix.
me_router = APIRouter(tags=["rescue"])

# The pilot's no-show rule (NO_SHOW_BLOCK_AT inside NO_SHOW_WINDOW_DAYS) lives
# in services/rescue_no_show.py since MEH-3226, so /admin/users reads the same
# numbers; imported above and re-exported here for the tests.
# BLOCKED_DETAIL and the pickup-code retry live in services/rescue_writes.py
# since MEH-3554, with the write routes' state changes.


def _offer_for_update(db: Session, offer_id: UUID) -> RescueOffer:
    """Load the offer with its row locked.

    MEH-773, via group_buys.py:238-258: without the lock two reservations can
    both read `qty_left = 1` and both decrement, overselling the bag. The
    `0 <= qty_left <= qty_total` CHECK then turns the loser into a failed
    transaction instead of negative stock — the lock is what makes it a clean
    409 instead.

    populate_existing() (MEH-2865 review): the offer is usually already in the
    session — `_order_or_404` loaded `order.offer` before the lock — and
    without it the query takes the lock but hands back that cached object, so
    `qty_left` is the value from BEFORE the lock. cancel_order then put bags
    back on top of a stale count. Same trap as auth.py's "DO NOT drop
    populate_existing()".
    """
    offer = (
        db.query(RescueOffer)
        .filter(RescueOffer.id == offer_id)
        .with_for_update()
        .populate_existing()
        .first()
    )
    if not offer:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=api_error_detail("rescue_bag_not_found", "הסל לא נמצא"),
        )
    return offer


@router.post(
    "/offers",
    response_model=RescueOfferOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_rescue_enabled), Depends(capabilities.bags_open)],
)
@limiter.limit("20/minute")
def create_offer(
    request: Request,
    body: RescueOfferCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> RescueOfferOut | RescueOffer:
    """Publish a bag for today or tomorrow at one pickup point (MEH-3702).

    NOT VALIDATED, and it is worth knowing why: the spec asks that
    `pickup_end` be at least 15 minutes before the business closes. There is
    nothing to compute that against. `opening_hours` is unbounded free text on
    both producers and locations, which the repo has already ruled is not
    computable (models.py:443-446), and `order_window` is a different fact —
    when ORDERS are accepted, not when the door shuts. Validating against it
    would enforce the wrong rule convincingly. MEH-2646 carries the decision.
    """
    active = RescueOffer.status == "active"
    once = create_once.look(request, db, RescueOffer, current_user.producer_id, active)
    if once.saved is not None:
        return once.saved
    with once.naming(db):
        return create_offer_for(db, current_user, body, background_tasks)


def create_offer_for(
    db: Session,
    current_user: User,
    body: RescueOfferCreate,
    background_tasks: BackgroundTasks,
    *,
    dry_run: bool = False,
) -> RescueOffer:
    """The create route's work after its gates, shared with the owner MCP tool
    (services/mcp_owner_rescue.py): image ownership, the AI check of an item's
    text, the insert and the new-bag alert. The caller runs the flag and
    capability gates first. `dry_run`: every check but the AI one, no commit;
    the caller rolls back (services/mcp_confirm_token.py)."""
    # MEH-4421: an item's photo must be the caller's own upload (MEH-3247),
    # as on every route that stores an image.
    assert_own_new_images(current_user, body.item_image_url)
    # MEH-4421 · MEH-4242: an item's name and description print on public
    # pages, so they get the AI check of every other public text, before
    # anything is written. A bag sends neither, so it costs no AI call.
    if not dry_run and (body.item_name or body.item_description):
        owner = db.get(Producer, current_user.producer_id)
        approved_edit_moderation.check_item(
            background_tasks,
            owner,
            None,
            body.model_dump(include={"item_name", "item_description"}),
            "rescue_item",
            bool(current_user.is_test or (owner is not None and owner.is_test)),
        )
    offer, producer = publish_offer(
        db,
        user=current_user,
        body=body,
        today=israel_today(),
        in_pilot=city_in_pilot,
        dry_run=dry_run,
    )
    if dry_run:
        return offer
    # MEH-3537: what gets queued lives in services/rescue_notify.py.
    queue_new_rescue_alert(
        background_tasks, db, producer, offer, RescueClock(israel_today(), utc_now())
    )
    return offer


@router.get(
    "/offers",
    response_model=list[RescueOfferPublicOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute", key_func=public_read_key)
def list_offers(  # noqa: PLR0913 — query params are the route's contract
    request: Request,
    city: str | None = Query(default=None),
    lat: float | None = Query(default=None, ge=-90, le=90),
    lng: float | None = Query(default=None, ge=-180, le=180),
    # MEH-4467: the bag page lists the same business's other bags.
    producer_id: UUID | None = Query(default=None),
    db: Session = Depends(get_db),
) -> list[RescueOfferPublicOut] | list[dict[str, Any]]:
    """Today's and tomorrow's bags that still have stock (MEH-3702). Public.

    Sold-out and cancelled offers are omitted rather than greyed out: the list
    is "what you can still get tonight", and chunk 4 has no empty-stock state.
    """
    pilot = rescue_cities()
    return public_offers(
        db,
        today=israel_today(),
        pilot=pilot,
        city=city,
        lat=lat,
        lng=lng,
        producer_id=producer_id,
    )


@router.get(
    "/offers/{offer_id}",
    response_model=RescueOfferDetailOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute")
def get_offer(
    request: Request,
    offer_id: UUID,
    db: Session = Depends(get_db),
) -> RescueOfferDetailOut | dict[str, Any]:
    """One of today's or tomorrow's bags, for its own page (MEH-3586). Public.

    A sold-out, cancelled or closed bag still answers, with `state` saying
    why; another day's bag, a test or unapproved business, or a town outside
    the pilot answers 404 — the same set the list never shows.
    """
    row = offer_detail(
        db, offer_id=offer_id, today=israel_today(), pilot=rescue_cities()
    )
    if row is None:
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("rescue_bag_not_found", "הסל הזה לא נמצא"),
        )
    return row


@router.get(
    "/offers/{offer_id}/seller",
    response_model=SellerDetailsOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("20/minute")
def rescue_offer_seller(
    request: Request, offer_id: UUID, db: Session = Depends(get_db)
) -> SellerDetails:
    """Who sells (MEH-4467): asked for when «פרטי המוכר» is opened, and only
    while the bag can be reserved. Never part of the bag itself."""
    row = offer_detail(
        db, offer_id=offer_id, today=israel_today(), pilot=rescue_cities()
    )
    offer = (
        db.get(RescueOffer, offer_id) if row and row["state"] == "available" else None
    )
    if (
        offer is None
        or offer.price_agorot == 0  # MEH-4900: a gift has no seller
        or capabilities.orders_stopped(db, offer.location.producer_id)
    ):
        raise HTTPException(
            status_code=404,
            detail=api_error_detail("rescue_bag_not_found", "הסל הזה לא נמצא"),
        )
    return seller_details(db, offer.location.producer)


@router.post(
    "/offers/{offer_id}/cancel",
    response_model=RescueOfferOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("20/minute")
def cancel_offer(
    request: Request,
    offer_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueOfferOut | RescueOffer:
    """The business pulls the whole bag offer. Every open reservation on it is
    cancelled with it; a bag already handed over stays handed.

    MEH-3897: a reservation the business marked paid gets the owners' refund
    email too (the money went to its own link). MEH-2738: each buyer whose
    reservation went with it gets one email after the commit (fail-open), and
    their page says the business cancelled (`list_my_reservations`). A window
    that already closed is refused: by then every bag is collected or a
    no-show, and cancelling would only rewrite the record.
    """
    return cancel_offer_for(db, current_user, offer_id, background_tasks)


def cancel_offer_for(
    db: Session, current_user: User, offer_id: UUID, background_tasks: BackgroundTasks
) -> RescueOffer:
    """The cancel route's work, shared with the owner MCP tool: cancel the
    offer and its open reservations, email the buyers, refund mail for paid."""
    paid_ids = paid_open_order_ids(db, offer_id)
    offer, buyer_ids = cancel_whole_offer(
        db, user=current_user, offer_id=offer_id, lock=_offer_for_update
    )
    try:
        queue_business_cancel_emails(
            background_tasks, db, offer, buyer_ids, israel_today()
        )
    except Exception as exc:  # the cancel is committed; a mail never undoes it
        capture_background_exception(exc, task="rescue_business_cancel_email")
        rollback_or_log(db, "rescue_business_cancel_email")
    _refund_paid_after_cancel(background_tasks, db, offer, paid_ids)
    return offer


def _refund_paid_after_cancel(
    background_tasks: BackgroundTasks, db: Session, offer: RescueOffer, ids: list[UUID]
) -> None:
    """MEH-3897: the orders read as paid before a whole-offer cancel that are
    now cancelled get the owners' refund email (queue_paid_refunds)."""
    if not ids:
        return
    orders = (
        db.query(RescueOrder)
        .filter(RescueOrder.id.in_(ids), RescueOrder.status == "cancelled")
        .all()
    )
    queue_paid_refunds(background_tasks, db, {offer.id: offer}, orders)


@router.get(
    "/orders/mine",
    response_model=list[RescueMyOrderOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute")
def list_my_reservations(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RescueMyOrderOut] | list[dict[str, Any]]:
    """The caller's own live reservations on today's and tomorrow's bags
    (MEH-2680, MEH-3702).

    Only the caller's rows, only today's and tomorrow's offers (Israel date), only
    `reserved` / `handed` / `no_show` (the page says the reservation is
    closed); a buyer's own cancel has nothing left to say. Carries the same fields as the
    reservation response, so the confirmation renders from either without a
    second shape.

    MEH-2738: plus the reservations the BUSINESS cancelled, flagged
    `cancelled_by_business`, so the page can say so instead of silently
    dropping the code. See `_business_cancelled_ids` for how they are told
    apart from a buyer's own cancel without a column for it.
    """
    rows = my_reservations(db, user_id=current_user.id, today=israel_today())
    for row in rows:
        row["review_goes_public"] = (
            row["status"] == "handed"
            and not row["reviewed"]
            and bag_review_goes_public(db, row["producer_id"], current_user)
        )
    return rows


@router.get(
    "/orders/history",
    response_model=list[RescueHistoryOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute")
def list_my_reservation_history(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[RescueHistoryOut] | list[dict[str, Any]]:
    """MEH-3698: the caller's own reservations from every day, newest first,
    with the business name — the bags in the one «ההזמנות שלי» list. Only the
    caller's rows; capped at `HISTORY_MAX_ROWS`."""
    return my_reservation_history(db, user_id=current_user.id)


def mail_reservation(
    background_tasks: BackgroundTasks,
    db: Session,
    user: User,
    offer: RescueOffer,
    order: RescueOrder,
) -> None:
    """Queue the two emails of a committed reservation; never raises."""
    # The reservation is committed. Nothing about preparing the email may turn
    # it into a 500: the buyer would read that as "not reserved" and retry.
    try:
        queue_reservation_email(
            background_tasks,
            user,
            offer,
            order,
            RescueClock(israel_today(), utc_now()),
        )
    except Exception as exc:  # noqa: BLE001 — fail-open by design (MEH-2715)
        capture_background_exception(exc, task="rescue_reservation_email")
        rollback_or_log(db, "rescue_reservation_email")
        logger.error("rescue reservation email not queued: %s", type(exc).__name__)
    # Apart from the buyer's: one that failed must not cost the business its own.
    try:
        queue_business_reservation_email(  # MEH-3313
            background_tasks, db, offer, order, today=israel_today()
        )
    except Exception as exc:  # noqa: BLE001 — fail-open by design (MEH-2715)
        capture_background_exception(exc, task="rescue_business_reservation_email")
        rollback_or_log(db, "rescue_business_reservation_email")
        logger.error(
            "rescue business reservation email not queued: %s", type(exc).__name__
        )


@router.post(
    "/orders",
    response_model=RescueOrderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("20/minute")
def create_order(
    request: Request,
    body: RescueOrderCreate,
    background_tasks: BackgroundTasks,
    # MEH-3225: verified email first — the code and no-show mails go there.
    current_user: User = Depends(require_verified_email),
    db: Session = Depends(get_db),
) -> RescueOrderCreatedOut | dict[str, object]:
    """Reserve bags and get the 4-digit code read out at the counter."""
    # A second bag is allowed, so only the browser's key says «the same tap».
    once = create_once.look(
        request, db, RescueOrder, current_user.id, RescueOrder.status == "reserved"
    )
    if once.saved is not None:
        return created_order_payload(once.saved, once.saved.offer)
    with once.naming(db):
        order, offer = reserve(
            db,
            user=current_user,
            body=body,
            today=israel_today(),
            lock=_offer_for_update,
        )
    mail_reservation(background_tasks, db, current_user, offer, order)
    return created_order_payload(order, offer)


@router.post(
    "/orders/{order_id}/handed",
    response_model=RescueHandedOut,  # MEH-4461: no user_id to the counter
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def mark_handed(
    request: Request,
    order_id: UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueHandedOut | RescueOrder:
    """The business hands the bag over against the code.

    A second call is a 409 naming `handed_at`, not a silent success: at the
    counter a repeated tap usually means the first one was not seen, and the
    honest answer is "already done at 18:42".
    """
    return hand_over(db, user=current_user, order_id=order_id, lock=_offer_for_update)


@router.post(
    "/orders/{order_id}/paid",
    response_model=RescueHandedOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def mark_paid(
    request: Request,
    order_id: UUID,
    body: RescuePaidIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueHandedOut | RescueOrder:
    """MEH-3897: the business marks the prepay received (its own Bit / PayBox,
    MEH-3895), or undoes a mistaken mark with `paid: false`."""
    return set_paid(
        db, user=current_user, order_id=order_id, paid=body.paid, lock=_offer_for_update
    )


@router.post(
    "/orders/{order_id}/no-show",
    response_model=RescueHandedOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def mark_no_show(  # noqa: PLR0913 — FastAPI-injected; MEH-3226 added background_tasks
    request: Request,
    order_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueHandedOut | RescueOrder:
    """The business records that nobody came for the bag — only after
    `pickup_end`: before that the buyer may still be on their way, and a
    no-show blocks reserving again. The buyer is mailed each time (MEH-3226)."""
    order = record_no_show(
        db, user=current_user, order_id=order_id, lock=_offer_for_update
    )
    try:  # MEH-3226: the mark is committed; a mail-side failure must not 500 it
        active = active_no_shows(db, order.user)
        queue_no_show_email(
            background_tasks,
            order,
            active=active,
            open_again=block_ends_on(db, order.user),
        )
    except Exception as exc:  # noqa: BLE001 — fail-open, like the MEH-2715 email
        capture_background_exception(exc, task="rescue_no_show_email")
        rollback_or_log(db, "rescue_no_show_email")
    return order


@router.post(
    "/orders/{order_id}/cancel",
    response_model=RescueOrderOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("20/minute")
def cancel_order(
    request: Request,
    order_id: UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueOrderOut | RescueOrder:
    """The buyer cancels, free, until the offer's `cancel_until`."""
    order, offer = buyer_cancel(
        db, user=current_user, order_id=order_id, lock=_offer_for_update
    )
    # Committed. A failure preparing the email must not turn a done cancel
    # into a 500 the buyer would read as "still reserved".
    try:
        queue_cancel_email(background_tasks, current_user, offer, order)
    except Exception as exc:  # noqa: BLE001 — fail-open, as the reservation email
        capture_background_exception(exc, task="rescue_cancel_email")
        rollback_or_log(db, "rescue_cancel_email")
        logger.error("rescue cancel email not queued: %s", type(exc).__name__)
    # MEH-3895: a prepaid bag — the business is told what to return.
    try:
        # MEH-4467: nothing was paid ahead, so it only hears the bag is free.
        if not queue_business_refund_email(
            background_tasks, db, offer, order, by_customer=True
        ):
            queue_business_release_email(background_tasks, db, offer, order)
    except Exception as exc:  # noqa: BLE001 — fail-open, same reason as above
        capture_background_exception(exc, task="rescue_refund_email")
        rollback_or_log(db, "rescue_refund_email")
        logger.error("rescue refund email not queued: %s", type(exc).__name__)
    return order


@router.post(
    "/orders/{order_id}/review",
    response_model=RescueReviewOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_rescue_enabled)],
)
# MEH-4242: each call can reach the AI moderator, so the review form's 20/day.
@limiter.limit("20/day")
def create_review(  # noqa: PLR0913 — all 6 args are FastAPI-injected; MEH-4242 added BackgroundTasks for the owner mail
    request: Request,
    order_id: UUID,
    body: RescueReviewCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> RescueReviewOut | RescueReview:
    """The buyer reviews a bag they actually collected. Once.

    MEH-4242: the stars and the comment are her review of the business,
    written by the one review writer (routers/reviews.py); what stays here is
    about the bag. The 409 comes first, so a second rating of the same bag
    never reaches the business review."""
    order = reviewable_order(db, user=current_user, order_id=order_id)
    assert_own_person_photo(current_user, body.photo_url, REVIEWS)  # MEH-3247
    if order.review is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=api_error_detail("rescue_already_reviewed", "כבר דירגתם את הסל הזה"),
        )
    # Two commits, no transaction across them: if the bag row fails after the
    # business review was written, a retry finds her review, skips it and
    # saves the chips (only the owner mail of the failed request is lost).
    public = review_from_rescue_bag(
        db,
        background_tasks,
        order.offer.location.producer_id,
        current_user,
        body,
    )
    return add_review(db, order=order, body=body, public=public)


@admin_router.post(
    "/users/{user_id}/clear-block",
    response_model=RescueNoShowStateOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def clear_no_show_block(
    request: Request,
    user_id: UUID,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """Release a buyer's no-show block.

    Writes `rescue_block_cleared_at` instead of zeroing the counter, so the
    no-show rows stay in the history for the chunk-5 metrics while stopping
    counting against the buyer. Returns both numbers, because a reset whose
    effect you cannot see is a reset you have to trust.
    """
    return clear_block(db, user_id=user_id)


@me_router.get(
    "/producers/me/rescue/orders",
    response_model=list[RescueOwnerOrderOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute")
def list_my_orders(
    request: Request,
    access: OrderAccess = Depends(require_hand_over_access),  # MEH-4461: staff too
    db: Session = Depends(get_db),
) -> list[RescueOwnerOrderOut] | list[dict[str, Any]]:
    """Today's and tomorrow's reservations across this business's pickup
    points, today's first (MEH-3702).

    Today and tomorrow, by the Israel clock: the dashboard is a counter tool, and a
    bag from last week is not something anyone hands over. Cancelled rows are
    included — a business that sees four codes and three people should be able
    to tell which one cancelled rather than wonder.

    No buyer identity is returned; see RescueOwnerOrderOut for why. Order staff
    (MEH-3526) read it too, so they can hand a bag over at the counter
    (MEH-4461); the owner-only actions check the owner themselves.
    """
    return business_orders_today(
        db, producer_id=access.producer_id, today=israel_today(), scope=access.scope
    )


@me_router.get(
    "/producers/me/rescue/offers",
    response_model=list[RescueOwnerOfferOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("120/minute")
def list_my_offers(
    request: Request,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[RescueOwnerOfferOut] | list[dict[str, Any]]:
    """Today's and tomorrow's bags across this business's pickup points, with
    what was left.

    The same two days, by the Israel clock, as the orders list beside it.
    """
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    return business_offers_today(
        db, producer_id=current_user.producer_id, today=israel_today()
    )


@me_router.get(
    "/producers/me/rescue/history",
    response_model=list[RescueOwnerHistoryOut],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def list_my_offer_history(
    request: Request,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[RescueOwnerHistoryOut] | list[dict[str, Any]]:
    """MEH-4461: «סלים קודמים» — this business's bags of the last 30 days,
    yesterday first. Read only; no buyer identity."""
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    return business_offer_history(
        db, producer_id=current_user.producer_id, today=israel_today()
    )


@me_router.put(
    "/producers/me/rescue/offers/{offer_id}/donated",
    response_model=RescueOwnerOfferOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def set_donated(
    request: Request,
    offer_id: UUID,
    body: RescueDonatedIn,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> RescueOwnerOfferOut | dict[str, Any]:
    """Record how many uncollected bags were given away free.

    Owner (or admin) of the offer's point only. Only after the window
    closed, and never more than was left over — a number above the leftover
    would inflate the pilot's «ניצלו» count with bags that were sold.
    """
    return record_donated(
        db, user=current_user, offer_id=offer_id, qty=body.qty, lock=_offer_for_update
    )


@admin_router.get(
    "/metrics",
    response_model=RescueMetricsOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def pilot_metrics(
    request: Request,
    days: int = Query(default=30, ge=1, le=365),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
) -> Any:
    """The pilot's four numbers, read-only.

    Rates come back as fractions, and as None when their denominator is zero:
    a pilot with no bags published yet has no sell-through, and reporting 0%
    would read as "nothing sold" rather than "nothing offered". That
    distinction is the whole point of a pilot metric.
    """
    return pilot_numbers(db, today=israel_today(), days=days)


@me_router.get(
    "/producers/me/rescue/typical-items",
    response_model=RescueTypicalItemsOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def get_typical_items(
    request: Request,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """«בדרך כלל: …» as it stands. An empty list when never set — the read
    never has to distinguish "no row" from "empty", only the first."""
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    return typical_items(db, producer_id=current_user.producer_id)


@me_router.put(
    "/producers/me/rescue/typical-items",
    response_model=RescueTypicalItemsOut,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def set_typical_items(
    request: Request,
    body: RescueTypicalItemsIn,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> Any:
    """Upsert the list. One row per business (uq_rescue_typical_items_producer),
    so this writes the existing row rather than racing a second insert."""
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    # MEH-4242: «בדרך כלל: …» prints on the public bag page — same AI check
    # as the business's other public text, before anything is written.
    producer = db.get(Producer, current_user.producer_id)
    if body.seen:  # MEH-3625: until the commit, so a second save compares with this one
        _lock_producer_updates(db, current_user.producer_id)  # type: ignore[arg-type]
    stored = typical_items(db, producer_id=current_user.producer_id)
    body = merge_whole(body, stored)  # MEH-3625
    approved_edit_moderation.check_list(
        background_tasks,
        producer,
        stored["items"],
        body.items,
        "rescue_items",
        bool(current_user.is_test or (producer is not None and producer.is_test)),
    )
    saved = save_typical_items(
        db,
        producer_id=current_user.producer_id,  # type: ignore[arg-type]
        body=body,
    )
    # MEH-4467: safety, as on a group buy: she reserved on the old list.
    if producer and (stored["allergens"] or None) != (saved["allergens"] or None):
        tell_bag_allergens_changed(db, producer, background_tasks)
    return saved


# ── MEH-3703: the weekly routine ────────────────────────────────────────────
# One routine per pickup point (producer_locations.rescue_schedule). Saving it
# publishes the days already in reach at once; the hourly job does the rest.
# A skip of a day that is already published cancels that bag through the same
# path as the dashboard's «ביטול», so every buyer gets the same email.


def _routine_call() -> RoutineCall:
    """MEH-3537: the clock and pilot check the routine service runs on,
    read from this module so a test that pins them here pins the service."""
    return RoutineCall(today=israel_today(), now=utc_now(), in_pilot=city_in_pilot)


@me_router.get(
    "/producers/me/rescue/schedules",
    response_model=list[RescueScheduleRow],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("60/minute")
def list_my_schedules(
    request: Request,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[RescueScheduleRow]:
    """Every pickup point of this business, with its routine or none."""
    if not current_user.producer_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=api_error_detail("no_linked_business", "אין בית עסק מקושר"),
        )
    # MEH-3537: the routine's rules live in services/rescue_routine_writes.py.
    return schedule_rows(db, current_user.producer_id, _routine_call())  # type: ignore[arg-type]


@me_router.put(
    "/producers/me/rescue/locations/{location_id}/schedule",
    response_model=RescueScheduleRow,
    dependencies=[Depends(require_rescue_enabled), Depends(capabilities.bags_open)],
)
@limiter.limit("30/minute")
def save_my_schedule(
    request: Request,
    location_id: UUID,
    body: RescueScheduleEditIn,
    current_user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> RescueScheduleRow:
    """Set or change the routine, then publish any day already in reach."""
    location = owned_location(db, current_user, location_id)
    return save_schedule(db, location, body, _routine_call())


@me_router.delete(
    "/producers/me/rescue/locations/{location_id}/schedule",
    response_model=RescueScheduleRow,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def delete_my_schedule(
    request: Request,
    location_id: UUID,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> RescueScheduleRow:
    """Stop the routine. Bags already published stay, as a pause leaves them."""
    location = owned_location(db, current_user, location_id)
    return clear_schedule(db, location, _routine_call())


@me_router.put(
    "/producers/me/rescue/schedules/skip-range",
    response_model=list[RescueScheduleRow],
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def skip_my_range(
    request: Request,
    body: RescueSkipRangeIn,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> list[RescueScheduleRow]:
    """A holiday or a vacation: skip, or bring back, every routine day in a
    range at every pickup point of this business, in one call. The range
    starts the day after tomorrow at the earliest, so no bag already up is in
    it and no reservation is cancelled; tomorrow is skipped from the strip.
    An account with no business has no points, so it gets an empty list."""
    return skip_range_everywhere(
        db,
        current_user.producer_id,  # type: ignore[arg-type]
        body,
        _routine_call(),
    )


@me_router.put(
    "/producers/me/rescue/locations/{location_id}/schedule/skips/{day}",
    response_model=RescueScheduleRow,
    dependencies=[Depends(require_rescue_enabled)],
)
@limiter.limit("30/minute")
def skip_my_day(  # noqa: PLR0913 — FastAPI-injected; the cancel needs background_tasks
    request: Request,
    location_id: UUID,
    day: date,
    background_tasks: BackgroundTasks,
    cancel_reserved: bool = False,
    current_user: User = Depends(require_producer),
    db: Session = Depends(get_db),
) -> RescueScheduleRow:
    """Skip one day, so the routine does not publish it.

    A day whose bag is already up loses it in the same transaction, through
    cancel_whole_offer, the dashboard's «ביטול», so its buyers get the same
    email. If someone reserved that bag, the first call answers 409 and the
    dashboard asks; the second sends `cancel_reserved=true`. The bag is read
    under its row lock, so a reservation cannot slip in between. Only a day
    on the routine's weekdays is touched."""
    location = owned_location(db, current_user, location_id)
    call = _routine_call()  # read after the row lock, as the clock was before
    bag = routine_bag_to_skip(db, location, day, call.now, cancel_reserved)
    mark_skip(location, day, call.today, skip=True)
    if bag is None:
        db.commit()
    else:
        # Commits the skip together with the cancel.
        paid_ids = paid_open_order_ids(db, bag.id)  # type: ignore[arg-type]
        offer, buyer_ids = cancel_whole_offer(
            db,
            user=current_user,
            offer_id=bag.id,  # type: ignore[arg-type]
            lock=_offer_for_update,
        )
        try:
            queue_business_cancel_emails(
                background_tasks, db, offer, buyer_ids, call.today
            )
        except Exception as exc:  # the cancel is committed; a mail never undoes it
            capture_background_exception(exc, task="rescue_business_cancel_email")
            rollback_or_log(db, "rescue_business_cancel_email")
        _refund_paid_after_cancel(background_tasks, db, offer, paid_ids)
    db.refresh(location)
    return schedule_row(db, location, call)


@me_router.delete(
    "/producers/me/rescue/locations/{location_id}/schedule/skips/{day}",
    response_model=RescueScheduleRow,
    dependencies=[Depends(require_rescue_enabled), Depends(capabilities.bags_open)],
)
@limiter.limit("30/minute")
def unskip_my_day(
    request: Request,
    location_id: UUID,
    day: date,
    current_user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> RescueScheduleRow:
    """Take a skip back. A day whose bag was already cancelled stays without
    one: a cancel told its buyers, and a bag that reappears would confuse them."""
    location = owned_location(db, current_user, location_id)
    return unskip_day(db, location, day, _routine_call())
