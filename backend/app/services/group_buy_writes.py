# guard-ok: backend/pyproject.toml is edit-denied for CC, its [tool.mypy].files line waits for Sapir
"""
Module:   group_buy_writes
Purpose:  Open a group buy and move it from one status to another, with every
          rule that goes with it (caps, prices, deadline, payment, the text
          check). The one path for the dashboard, the admin and the AI apps.
Touches:  group_buys, the billing ledger, the refund notes and the emails.
          Commits.
Does NOT: decide who may write or lock the row: the caller has done both.
          Join or leave a group (routers/group_buys.py).
Related:  app/routers/group_buys.py, app/services/mcp_owner_group_buys.py,
          app/services/group_buy_views.py
History:  MEH-4467 (moved out of routers/group_buys.py, no behaviour change)
"""

from typing import Literal
from uuid import UUID

from app.api_errors import api_error_detail
from app.limits import enforce_cap
from app.models.models import GroupBuy, GroupBuyCommit, Producer, User
from app.schemas.schemas import GroupBuyCreate
from app.services import (
    approved_edit_moderation,
    billing_ledger,
    capabilities,
    indexnow,
)
from app.services.buyer_language import CustomerEmail
from app.services.group_buy_closing import close_group_list
from app.services.group_buy_notifications import send_cancelled_notifications
from app.services.group_buy_pickup_place import own_location
from app.services.group_buy_state import OWNER_TRANSITIONS, move
from app.services.prepay_refunds import (
    Mail,
    group_buy_cancel_mails,
    group_payers,
    queue_mails,
)
from app.utils.clock import utc_now
from app.utils.money import format_price
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy.orm import Session
from app.constants import GROUP_BUY_LIVE_STATUSES


def create_group_buy_for(  # noqa: PLR0913 — the save, its actor, its tasks, its dry run
    db: Session,
    producer: Producer,
    data: GroupBuyCreate,
    *,
    actor: User,
    background_tasks: BackgroundTasks,
    dry_run: bool = False,
) -> GroupBuy:
    """Open a group buy for `producer`. MEH-2109: the ONE create path, for the
    owner's POST /group-buys and her MCP tool (services/mcp_owner_group_buys.py),
    so every rule below holds for both. `actor` is who pressed save; the caller
    has already decided she may write for `producer`. `dry_run`: every check
    but the AI one, no commit; the caller rolls back (services/mcp_confirm_token.py)."""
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
            GroupBuy.status.in_(GROUP_BUY_LIVE_STATUSES),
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
    if not dry_run:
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
    if dry_run:
        db.flush()
        db.refresh(gb)
        return gb
    db.commit()
    db.refresh(gb)

    # MEH-2828: tell the people who saved this business (and kept the new
    # toggle on) that it opened a group buy. Fired here only — on create, with
    # the row committed and open — never on edit, funded or cancel. Same
    # fan-out, channels and 24h cap as the other four alert types.
    from app.services.alert_sends import fire_alerts
    from app.schemas.schemas import AlertContent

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


_REFUSED_TRANSITION = "אי אפשר לשנות את קבוצת הרכישה למצב הזה"


def _refuse_unless_allowed(
    gb: GroupBuy, new_status: str, expected_status: str | None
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
    if (str(gb.status), new_status) not in OWNER_TRANSITIONS:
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
        CustomerEmail(email, locale)
        for email, locale in db.query(User.email, User.locale)
        .join(GroupBuyCommit, GroupBuyCommit.user_id == User.id)
        .filter(GroupBuyCommit.group_buy_id == gb.id)
        .filter(User.id != actor_id)
        .filter(User.email_verified.is_(True))  # MEH-4900: an address she proved
        .all()
    ]


def change_group_buy_status(  # noqa: PLR0913 — keyword facts of one change
    db: Session,
    gb: GroupBuy,
    new_status: str,
    expected_status: str | None,
    *,
    by: Literal["owner", "admin"],
    actor_id: UUID,
    background_tasks: BackgroundTasks,
) -> None:
    """Move a group buy by OWNER_TRANSITIONS, with its emails.
    MEH-2109: the ONE path a person has: PATCH /group-buys/{id}/status, the
    owner's MCP tool, and the admin route (MEH-2866: same table, lock and
    emails; `by` only tells the refund note who cancelled). The caller holds
    the row lock and has checked who may do it."""
    _refuse_unless_allowed(gb, new_status, expected_status)

    # MEH-2435 chunk 4: tell every participant the group was cancelled.
    # Recipients are resolved here, while the session is open; the background
    # task gets plain strings (as in _maybe_notify_funded). Sent once by
    # construction: cancelled is final in OWNER_TRANSITIONS and this check ran
    # under the row lock, so a repeat cancel is a 409 above and never gets here.
    participant_emails: list[str] = []
    refund: list[Mail] = []
    payers: list[str] = []
    if new_status == "cancelled":
        participant_emails = _cancel_recipients(db, gb, actor_id)
        refund = group_buy_cancel_mails(db, gb, by)  # MEH-3897
        payers = group_payers(db, gb)

    title = gb.title
    producer_name = gb.producer.name if gb.producer else ""
    producer_is_test = bool(gb.producer and gb.producer.is_test)  # MEH-2952
    is_public = indexnow.is_public_business(gb.producer)  # MEH-2852

    move(gb, new_status)
    close_group_list(db, gb, background_tasks)  # MEH-4467
    if new_status == "fulfilled":  # MEH-3179: each participant's order counts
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
            producer_id=str(gb.producer_id),
        )
