"""
Module:   capabilities
Purpose:  The one place that answers "what may this business do?" — so no
          route reads `producer.plan` or a billing column on its own. While
          `pricing.BILLING_PHASE` is "launch" every paid tool is open to every
          business (ADR-042).
          Once billing is on, a business whose state is `page_only` or
          `unpaid` cannot open NEW paid bookings; what exists carries on.
          `page_only` (it did not approve the payment terms) also takes no new
          paid order from a customer (orders_stopped). So does a business that
          owes for too long, once pricing.DEBT_STOPS_ORDERS is on.
Touches:  reads `business_billing` (one row) when billing is on; writes nothing.
Does NOT: charge, decide prices (app/pricing.py), or move a business from one
          state to another (services/billing_track.py). Does NOT close the
          page, WhatsApp sign-up or free sign-up — those are never paid tools.
Related:  app/pricing.py · the gallery cap is MAX_GALLERY_IMAGES in
          app/limits.py, the same for every plan (MEH-4229) ·
          frontend dashboard edit cards (still read `plan` until MEH-3182).
History:  MEH-3181 (creation, 2026-11-14) · MEH-3180 (billing states and the
          paid-tool gate, switched off, 2026-11-14).
"""

from __future__ import annotations

from typing import Any, Final, cast
from uuid import UUID

from fastapi import Depends, HTTPException
from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app import pricing
from app.api_errors import api_error_detail
from app.auth import require_verified_producer
from app.database import get_db
from app.models.billing import BILLING_STATES, BusinessBilling
from app.models.billing_accounts import BillingNotice, BillingTrack
from app.models.models import Producer, User
from app.services.billing_debt import debt_stopped
from app.utils.clock import israel_today

# ---------- Billing states and paid tools (MEH-3180) ----------

LAUNCH_STATE: Final = "launch"
# launch    — the default; the business has not been asked to pay.
# notice    — it reached the amount and got its written notice; still open.
# active    — it chose a track and pays.
# page_only — its notice ended and it did not approve the payment terms (Sapir
#             24/12/2026): nothing is charged, the shop stays, and customers
#             cannot place a new paid order until it approves.
# unpaid    — a charge was not paid after the reminder.
CLOSED_STATES: Final = frozenset({"page_only", "unpaid"})

# Closed also to the customer: a page that is already open takes no new paid
# order. `unpaid` is not here (ADR-042: what is open goes on, and so do orders).
STOPPED_STATES: Final = frozenset({"page_only"})
# The states where a notice that ran out with no approval stops orders too.
NOTICE_CAN_STOP: Final = ("notice", "active", "unpaid")

# The notices that end in a track (business terms §4).
TRACK_NOTICES: Final = ("start", "joiner_end")

# The tools docs/PRICING.md names as paid. A sign-up is paid only when it has
# a price AND runs through the site's form (WhatsApp / a link / free: never).
# `product_orders` (MEH-3216) is listed with no route yet: the route that turns
# ordering on for a business joins PAID_TOOL_ROUTES when that work lands.
PAID_TOOLS: Final = ("paid_signup", "group_buy", "rescue_bags", "product_orders")

# How a route of each tool asks (the guard test looks for this call).
PAID_TOOL_CALLS: Final = {
    "paid_signup": "capabilities.require_paid_signup(",
    "group_buy": 'capabilities.require_paid_tool(db, producer.id, "group_buy")',
    # A route dependency, on the decorator (rescue.py is at its size limit).
    "rescue_bags": "Depends(capabilities.bags_open)",
    "product_orders": 'capabilities.require_paid_tool(db, producer.id, "product_orders")',
}

# Every route that opens a NEW paid booking, by tool. The guard test
# (tests/test_meh3180_billing_state.py) fails when one of them stops asking,
# and when a state in BILLING_STATES has no answer here.
PAID_TOOL_ROUTES: Final = {
    "paid_signup": (
        "app.routers.events:create_event",
        "app.routers.events:update_event",
        "app.routers.experiences:submit_experience",
        "app.routers.experiences:update_experience",
        # MEH-3873: the admin writing for a business, through the same writers.
        "app.routers.admin_business_content:admin_create_business_event",
        "app.routers.admin_business_content:admin_update_business_event",
        "app.routers.admin_business_content:admin_create_business_experience",
        "app.routers.admin_business_content:admin_update_business_experience",
    ),
    "group_buy": ("app.routers.group_buys:create_group_buy",),
    "rescue_bags": ("app.routers.rescue:create_offer",),
    "product_orders": (),
}

SITE_FORM: Final = "site_form"
PAID_TOOL_CLOSED_DETAIL: Final = (
    "הכלי הזה סגור כרגע להזמנות חדשות בתשלום. "
    "הזמנות קיימות ממשיכות כרגיל, והחנות שלכם נשארת פעילה."
)


# The page a person opens for it is named in the site's copy, he.json
# error.api.billing_approve_first.
APPROVE_FIRST_DETAIL: Final = api_error_detail(
    "billing_approve_first",
    "כדי לקבל הזמנות והרשמות חדשות בתשלום צריך קודם לאשר את תנאי התשלום. "
    "הזמנות שכבר קיבלתם ממשיכות כרגיל, והחנות שלכם פעילה.",
)


def billing_state(db: Session, producer_id: Any) -> str:
    """The business's billing state. No row is the launch default."""
    if producer_id is None:
        return LAUNCH_STATE
    row = (
        db.query(BusinessBilling.state)
        .filter(BusinessBilling.producer_id == producer_id)
        .first()
    )
    return str(row[0]) if row else LAUNCH_STATE


def paid_tools_open(state: str | None) -> bool:
    """May a business in this state open NEW paid bookings?"""
    current = state or LAUNCH_STATE
    if current not in BILLING_STATES:
        raise ValueError(f"unknown billing state: {current!r}")
    if not pricing.billing_is_on():
        return True
    return current not in CLOSED_STATES


def orders_stopped(db: Session, producer_id: Any) -> bool:
    """May customers NOT place a new paid order with this business now? Asked
    where an order, a paid sign-up, a group join or a bag is taken. Free
    sign-ups and direct contact never ask. No query while billing is off."""
    if not pricing.billing_is_on() or producer_id is None:
        return False
    return bool(stopped_among(db, [producer_id]))


def stopped_among(db: Session, producer_ids: list[Any]) -> set[Any]:
    """orders_stopped() for one page of businesses, in one query."""
    if not pricing.billing_is_on():
        return set()
    rows = db.execute(
        stopped_businesses().where(BusinessBilling.producer_id.in_(producer_ids))
    )
    return {row[0] for row in rows}


def stopped_businesses() -> Any:
    """The ids orders_stopped() answers yes for, as a subquery for a listing.
    Two reasons, each ending on its own: payment terms not approved, and a debt
    (services/billing_debt.py, while pricing.DEBT_STOPS_ORDERS is on)."""
    stopped = _terms_not_approved()
    if pricing.DEBT_STOPS_ORDERS:
        stopped = or_(stopped, BusinessBilling.producer_id.in_(debt_stopped()))
    return select(BusinessBilling.producer_id).where(stopped)


def _terms_not_approved() -> Any:
    """SQL on business_billing: its notice ended and it approved nothing.

    A notice ends at midnight, and the daily run writes the state in the
    morning, or after Shabbat. In between the state still says `notice` (or
    `active`, when the reduced months end), and a business that owes stays
    `unpaid`. So a notice that is over with no track for the day after it
    counts too (the same rule as billing_track.stopped_since)."""
    last_day = (
        select(func.max(BillingNotice.ends_on))
        .where(
            BillingNotice.producer_id == BusinessBilling.producer_id,
            BillingNotice.kind.in_(TRACK_NOTICES),
        )
        .scalar_subquery()
    )
    approved = exists().where(
        BillingTrack.producer_id == BusinessBilling.producer_id,
        BillingTrack.ends_before.is_(None),
        BillingTrack.starts_on > last_day,
    )
    return or_(
        BusinessBilling.state.in_(STOPPED_STATES),
        and_(
            BusinessBilling.state.in_(NOTICE_CAN_STOP),
            last_day < israel_today(),
            ~approved,
        ),
    )


def _waits_for_approval(db: Session, producer_id: Any) -> bool:
    """Is approving the payment terms what opens this business's orders?"""
    waits = select(BusinessBilling.producer_id).where(
        BusinessBilling.producer_id == producer_id, _terms_not_approved()
    )
    return db.execute(waits).first() is not None


def is_paid_site_signup(price: Any, method: Any, *, on_request: Any = False) -> bool:
    """A sign-up through the site's form with a price. «מחיר בפנייה» (MEH-4423)
    holds no price but is not free, so it counts as priced; otherwise hiding
    the price would reopen paid sign-ups for a closed business. The fee stays
    0 for it (services/billing_ledger.py): the site does not know the amount."""
    return method == SITE_FORM and (bool(on_request) or (price or 0) > 0)


def require_paid_signup(  # noqa: PLR0913 — keyword-only pairs: now vs before
    db: Session,
    producer_id: Any,
    *,
    price: Any,
    method: Any,
    running: bool = True,
    was_price: Any = None,
    was_method: Any = None,
    was_running: bool = False,
    date: Any = None,
    was_date: Any = None,
    on_request: Any,
    was_on_request: Any = False,
) -> None:
    """Ask only when this write OPENS a paid site sign-up: a new item, an edit
    that turns a free / WhatsApp item into one, or one that brings a cancelled
    or past paid item back (reactivating it, moving its date forward). An item
    that is already an open paid site sign-up stays editable, and cancelling
    is never asked (what exists carries on). One open item must not serve as
    an endless supply of new paid bookings, so moving its date LATER or raising
    its price also asks (`date` / `was_date`; a create passes neither).
    `on_request` / `was_on_request`: «מחיר בפנייה» counts as priced (MEH-4423).

    `running` = active and not in the past, after the write; `was_running` =
    the same before it. A create passes neither."""
    opens = is_paid_site_signup(price, method, on_request=on_request) and running
    was_open = (
        is_paid_site_signup(was_price, was_method, on_request=was_on_request)
        and was_running
    )
    later = date is not None and was_date is not None and date > was_date
    # Hiding the price is not cheaper: «מחיר בפנייה» can charge anything, so
    # switching an open priced item to it asks too (MEH-4423 review).
    dearer = (price or 0) > (was_price or 0) or (
        bool(on_request) and not bool(was_on_request)
    )
    if opens and (not was_open or later or dearer):
        require_paid_tool(db, producer_id, "paid_signup")


def is_running(is_active: Any, event_date: Any) -> bool:
    """An item takes sign-ups while it is active and its date has not passed."""
    return bool(is_active) and event_date is not None and event_date >= israel_today()


def require_paid_tool(db: Session, producer_id: Any, tool: str) -> None:
    """403 with a Hebrew reason when the business may not open a new paid
    booking. Costs no query while billing is off."""
    if tool not in PAID_TOOLS:
        raise ValueError(f"unknown paid tool: {tool!r}")
    # A host with no business is never billed (the ledger skips it too).
    if not pricing.billing_is_on() or producer_id is None:
        return
    if _waits_for_approval(db, producer_id):
        raise HTTPException(status_code=403, detail=APPROVE_FIRST_DETAIL)
    if orders_stopped(db, producer_id) or not paid_tools_open(
        billing_state(db, producer_id)
    ):
        raise HTTPException(status_code=403, detail=PAID_TOOL_CLOSED_DETAIL)


# MEH-4503: the refusal an organizer gets on every bag-publishing route.
# api_error_detail, not a bare sentence (MEH-1943): the copy lives in
# frontend/messages/*.json under error.api.rescue_organizer_no_bags.
ORGANIZER_NO_BAGS_DETAIL: Final = api_error_detail(
    "rescue_organizer_no_bags", "מארגן שווקים ואירועים לא יכול לפרסם סל הפתעה"
)


def bags_open(
    current_user: User = Depends(require_verified_producer),
    db: Session = Depends(get_db),
) -> None:
    """Route dependency for publishing a rescue bag."""
    producer_id = cast("UUID | None", current_user.producer_id)
    # MEH-4503: a bag is selling, and an organizer sells nothing (ADR-036).
    # The dashboard hides the tile; this is the server half, as in
    # group_buys.py (MEH-2459).
    kind = db.query(Producer.kind).filter(Producer.id == producer_id).scalar()
    if kind is not None and kind != "producer":
        raise HTTPException(status_code=403, detail=ORGANIZER_NO_BAGS_DETAIL)
    require_paid_tool(db, producer_id, "rescue_bags")
