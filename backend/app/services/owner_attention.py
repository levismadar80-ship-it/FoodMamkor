"""
Module:   owner_attention
Purpose:  The «מה ממתין לטיפול» card on the business dashboard home (MEH-3108):
          what is waiting for the owner right now — reviews with no reply,
          new sign-ups to her events / workshops, group buys that reached
          their goal and still need her.
Touches:  Reads producer_reviews, registrations (+ events, experiences),
          group_buys. No writes.
Does NOT: send anything (the per-event emails live in content_notifications
          / registrations / group_buy_notifications), or decide wording —
          the frontend renders the counts.
Related:  backend/app/routers/producer_me.py `dashboard` (the only caller) ·
          frontend/components/producer/OwnerAttentionCard.jsx.
History:  MEH-3108 (creation); MEH-3430 (product count for the menu row);
          MEH-3445 (products with no allergen declaration); MEH-3767 (live
          rescue bags — the home's rescue card became this row); MEH-3180 (the
          billing notice under way); MEH-4467 (the page contradicts itself,
          and a kashrut certificate about to end).
"""

import logging
from datetime import date, timedelta
from typing import Any, TypedDict
from uuid import UUID

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    Event,
    Experience,
    Producer,
    Product,
    ProducerLocation,
    ProducerReview,
    Registration,
    RescueOffer,
)
from app.models.models import GroupBuy
from app.services import billing_track
from app.services.document_expiry_email import DAYS_BEFORE, kashrut_day
from app.services.kashrut_status import kashrut_current
from app.services.page_contradictions import Contradiction, page_contradictions
from app.services.page_payoffs import product_photo_counts
from app.services.seller_details import needs_seller_number  # MEH-4467
from app.utils.clock import israel_today, utc_now
from app.services.review_conflicts import conflict_free  # MEH-3258

logger = logging.getLogger(__name__)

# A sign-up is "new" for a week — the same window as the home's numbers.
NEW_SIGNUP_DAYS = 7


class SignupItem(TypedDict):
    kind: str  # "event" | "experience"
    title: str
    count: int


class BillingNoticeItem(TypedDict):
    # The last day to approve the payment terms; None once it passed.
    choose_until: date | None
    # False = already approved.
    waiting: bool
    # The day passed with no approval: customers cannot order for pay.
    stopped: bool


class _PageRows(TypedDict):
    # MEH-4467: where the page contradicts itself, at most one row of a kind
    page_checks: list[Contradiction]
    # the last day of a checked kashrut certificate, when it is near
    kashrut_ends_on: date | None


class OwnerAttention(_PageRows):
    unreplied_reviews: int
    new_signups: list[SignupItem]
    funded_group_buys: int
    pending_orders: int
    products: int  # MEH-3430: 0 → the «העלאת תפריט» row
    products_no_allergens: int  # MEH-3445: > 0 → the «לסימון» row
    products_no_photo: int  # MEH-4823: > 0 → the «להוספה» row
    live_rescue_offers: int  # MEH-3767: > 0 → the rescue-bags row
    billing_notice: BillingNoticeItem | None  # MEH-3180: a notice runs
    seller_number_missing: bool  # MEH-4467: sells on the site, no number saved


def _unreplied_reviews(db: Session, producer_id: UUID) -> int:
    # Same visibility as the public list (reviews.py `list_reviews`): a hidden
    # review, or any review of an organizer (ADR-036), is not on the page, so
    # it is not waiting for an answer. MEH-3258: nor is a review whose author
    # is in conflict (owns this business or a competitor) — off the page too.
    n: Any = (
        db.query(func.count(ProducerReview.id))
        .join(Producer, Producer.id == ProducerReview.producer_id)
        .filter(
            ProducerReview.producer_id == producer_id,
            ProducerReview.is_hidden.is_(False),
            ProducerReview.reply.is_(None),
            Producer.kind == "producer",
            conflict_free(),
        )
        .scalar()
    )
    return int(n or 0)


def _new_signups(db: Session, producer_id: UUID, host_user_id: Any) -> list[SignupItem]:
    since = utc_now() - timedelta(days=NEW_SIGNUP_DAYS)
    live = (Registration.status == "registered", Registration.created_at >= since)
    events: list[Any] = (
        db.query(Event.title, func.count(Registration.id))
        .join(Registration, Registration.event_id == Event.id)
        .filter(Event.producer_id == producer_id, *live)
        .group_by(Event.id, Event.title)
        .all()
    )
    items: list[SignupItem] = [
        {"kind": "event", "title": str(t), "count": int(c)} for t, c in events
    ]
    if host_user_id is not None:
        workshops: list[Any] = (
            db.query(Experience.title, func.count(Registration.id))
            .join(Registration, Registration.experience_id == Experience.id)
            .filter(Experience.host_user_id == host_user_id, *live)
            .group_by(Experience.id, Experience.title)
            .all()
        )
        items += [
            {"kind": "experience", "title": str(t), "count": int(c)}
            for t, c in workshops
        ]
    # Most sign-ups first, title as the tie-break so the card's top row is
    # stable between loads.
    return sorted(items, key=lambda i: (-i["count"], i["title"]))


def _funded_group_buys(db: Session, producer_id: UUID) -> int:
    # «funded» = reached its goal; it stays there until the owner closes or
    # delivers it (group_buys.py:465), so it is still waiting for her.
    n: Any = (
        db.query(func.count(GroupBuy.id))
        .filter(GroupBuy.producer_id == producer_id, GroupBuy.status == "funded")
        .scalar()
    )
    return int(n or 0)


def _pending_orders(db: Session, producer_id: UUID) -> int:
    # MEH-3316: on-site order requests waiting for her answer. Zero while
    # ordering is off on this server, so the row never shows for a dark feature.
    from app.models.product_orders import ProductOrder
    from app.services.product_order_guards import product_orders_enabled

    if not product_orders_enabled():
        return 0
    n: Any = (
        db.query(func.count(ProductOrder.id))
        .filter(
            ProductOrder.producer_id == producer_id, ProductOrder.status == "pending"
        )
        .scalar()
    )
    return int(n or 0)


def _products(db: Session, producer_id: UUID) -> int:
    # MEH-3430: a business with no products yet gets the menu-upload row.
    n: Any = (
        db.query(func.count(Product.id))
        .filter(Product.producer_id == producer_id)
        .scalar()
    )
    return int(n or 0)


def _products_no_photo(db: Session, producer_id: UUID) -> int:
    # MEH-4823: the same count as the insights card and the weekly email.
    total, with_photo = product_photo_counts(db, producer_id)
    return total - with_photo


def _products_no_allergens(db: Session, producer_id: UUID) -> int:
    # MEH-3445: a published product where neither «מכיל» nor «עלול להכיל» is
    # ticked, nor «אין במוצר אלרגנים מהרשימה» — the sheet then says
    # «בית העסק לא ציין אלרגנים» (MEH-3439).
    # A draft is not on the page yet, so it is not waiting for her.
    n: Any = (
        db.query(func.count(Product.id))
        .filter(
            Product.producer_id == producer_id,
            Product.is_draft.is_(False),
            Product.allergens.is_(None),
            Product.may_contain.is_(None),
            # «אין במוצר אלרגנים מהרשימה» is a declaration, not a gap.
            Product.no_allergens.is_(False),
        )
        .scalar()
    )
    return int(n or 0)


def _live_rescue_offers(db: Session, producer_id: UUID) -> int:
    # MEH-3767: the same "live" as booking_cancellations._live_offers_query —
    # active, pickup not over. Sold out still counts: she has codes to hand over.
    n = (
        db.query(func.count(RescueOffer.id))
        .join(ProducerLocation, RescueOffer.producer_location_id == ProducerLocation.id)
        .filter(
            ProducerLocation.producer_id == producer_id,
            RescueOffer.status == "active",
            RescueOffer.pickup_end > utc_now(),
        )
        .scalar()
    )
    return int(n or 0)


def _billing_notice(db: Session, producer_id: UUID) -> BillingNoticeItem | None:
    # MEH-3180: the written notice of business terms §4 is under way, or it ended with
    # no approval and paid orders stopped. The row links to the screen where
    # the payment terms are approved.
    notice: Any = billing_track.open_notice(db, producer_id)
    if notice is not None:
        waiting = billing_track.chosen_for(db, notice) is None
        if notice.kind == "joiner_end" and not waiting:
            return None  # it is charged already and has chosen: nothing begins
        return {"choose_until": notice.ends_on, "waiting": waiting, "stopped": False}
    producer: Any = db.get(Producer, producer_id)
    if billing_track.stopped_since(db, producer) is None:
        return None
    return {"choose_until": None, "waiting": True, "stopped": True}


def _page_rows(db: Session, producer_id: UUID) -> _PageRows:
    """The rows about the page itself. A guard of its own: they read free
    text, and a sentence that breaks a rule must not hide a waiting order."""
    try:
        producer: Any = db.get(Producer, producer_id)
        return {
            "page_checks": page_contradictions(producer),
            "kashrut_ends_on": _kashrut_ends_on(producer),
        }
    except Exception:  # noqa: BLE001 — logged; the rest of the card stays
        logger.exception("page checks failed for producer %s", producer_id)
        db.rollback()
        return {"page_checks": [], "kashrut_ends_on": None}


def _kashrut_ends_on(producer: Any) -> date | None:
    """From the day of the first reminder email (document_expiry_email.py),
    until the badge drops by itself."""
    if not kashrut_current(producer.kashrut_verified_at, producer.kashrut_expires_at):
        return None
    last = kashrut_day(producer.kashrut_expires_at)
    if last is None or (last - israel_today()).days > max(DAYS_BEFORE):
        return None
    return last


def owner_attention(
    db: Session, producer_id: UUID, host_user_id: Any
) -> OwnerAttention:
    """Counts for the card. `host_user_id` is the owner's user id — a
    workshop is keyed on its host user, not on the business (models.py
    Experience).

    Fail-soft: the card is a convenience, so a failed count returns an empty
    card instead of failing the whole dashboard load."""
    try:
        return _counts(db, producer_id, host_user_id)
    except Exception:  # noqa: BLE001 — logged; the dashboard must still load
        logger.exception("owner_attention failed for producer %s", producer_id)
        db.rollback()
        return {
            "unreplied_reviews": 0,
            "new_signups": [],
            "funded_group_buys": 0,
            "pending_orders": 0,
            # Unknown, not zero: a failed count must not tell her she has none.
            "products": -1,
            "products_no_allergens": 0,
            "products_no_photo": 0,
            "live_rescue_offers": 0,
            "billing_notice": None,
            "seller_number_missing": False,
            "page_checks": [],
            "kashrut_ends_on": None,
        }


def _counts(db: Session, producer_id: UUID, host_user_id: Any) -> OwnerAttention:
    return {
        "unreplied_reviews": _unreplied_reviews(db, producer_id),
        "new_signups": _new_signups(db, producer_id, host_user_id),
        "funded_group_buys": _funded_group_buys(db, producer_id),
        "pending_orders": _pending_orders(db, producer_id),
        "products": _products(db, producer_id),
        "products_no_allergens": _products_no_allergens(db, producer_id),
        "products_no_photo": _products_no_photo(db, producer_id),
        "live_rescue_offers": _live_rescue_offers(db, producer_id),
        "billing_notice": _billing_notice(db, producer_id),
        # The number is saved on the orders screen, which a switched-off
        # ordering feature hides.
        "seller_number_missing": bool(settings.product_orders_enabled)
        and needs_seller_number(db, producer_id, host_user_id),
        **_page_rows(db, producer_id),
    }
