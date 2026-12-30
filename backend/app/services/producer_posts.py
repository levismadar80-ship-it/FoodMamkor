"""
Module:   producer_posts (service)
Purpose:  Which of a business's updates are live, newest first (MEH-4569): the
          one read the business page, the owner's screen, the cap and the
          follower alert share.
          Also what each update's alert did, for the owner (MEH-4467).
Touches:  DB tables producer_posts, alert_log, product_orders (read);
          BackgroundTasks (the follower alert).
Does NOT: write or moderate a post (routers/producer_posts.py) or delete
          expired rows (services/retention_purge.py).
Related:  app/services/producer_detail.py detail_payload (puts the live posts
          on the public page payload) · app/routers/alerts.py fire_alerts.
History:  MEH-4569 (creation); MEH-4467 (owner_posts, 30/12/2026).
"""

from datetime import datetime, timedelta
from typing import TYPE_CHECKING, Any, cast
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.engagement import AlertLog
from app.models.producer_posts import ProducerPost
from app.models.product_orders import NOT_A_SALE, ProductOrder, ProductOrderEvent
from app.schemas.producer_posts import OwnerPostOut, ProducerPostOut
from app.services.kashrut_claim_words import kashrut_gated, text_claims
from app.services.search_terms import RARE_BELOW
from app.utils.clock import utc_now

if TYPE_CHECKING:
    from app.routers.alerts import AlertContent


def live_posts_query(db: Session, producer_id: Any, now: datetime | None = None) -> Any:
    """Posts of one business that have not expired, newest first. MEH-4467:
    also those that wait for their time, so not what a visitor sees: that is
    `public_posts`."""
    moment = now or utc_now()
    return (
        db.query(ProducerPost)
        .filter(
            ProducerPost.producer_id == producer_id,
            ProducerPost.expires_at > moment,
        )
        .order_by(ProducerPost.created_at.desc(), ProducerPost.id.desc())
    )


def live_post_count(db: Session, producer_id: Any) -> int:
    """What the cap counts: an expired post does not hold a slot, a waiting
    one does."""
    return int(live_posts_query(db, producer_id).count())


def public_posts(db: Session, producer_id: Any) -> list[ProducerPostOut]:
    """The live posts the business page shows. Bounded by MAX_LIVE_POSTS,
    which the create route enforces on the same set."""
    return [
        ProducerPostOut.model_validate(p)
        for p in live_posts_query(db, producer_id).filter(
            ProducerPost.publish_at.is_(None)
        )
    ]


_ORDERED_WITHIN = timedelta(days=7)


def owner_posts(db: Session, producer_id: Any) -> list[OwnerPostOut]:
    """MEH-4467: the owner's live posts, each with how many people its alert
    went to and, once that week is over, how many of them ordered in it. A ledger row counts
    for the post it names; one that names none is not guessed from its time."""
    posts = list(live_posts_query(db, producer_id))
    if not posts:
        return []
    # One row per person and post: the first message, when two channels sent.
    sends: dict[Any, dict[Any, datetime]] = {}
    for post_id, user_id, first_sent in (
        db.query(AlertLog.post_id, AlertLog.user_id, func.min(AlertLog.sent_at))
        .filter(
            AlertLog.producer_id == producer_id,
            AlertLog.post_id.in_([post.id for post in posts]),
        )
        .group_by(AlertLog.post_id, AlertLog.user_id)
    ):
        sends.setdefault(post_id, {})[user_id] = first_sent
    orders = _orders_of(db, producer_id, {u for sent in sends.values() for u in sent})
    return [_with_results(post, sends.get(post.id, {}), orders) for post in posts]


def _orders_of(
    db: Session, producer_id: Any, user_ids: set[Any]
) -> list[tuple[Any, datetime]]:
    if not user_ids:
        return []
    rows = db.query(ProductOrder.user_id, ProductOrder.created_at).filter(
        ProductOrder.producer_id == producer_id,
        ProductOrder.user_id.in_(user_ids),
        ProductOrder.source == "site",
        ProductOrder.status.notin_(NOT_A_SALE),
        # The weekly job made it (product_order_create._creator): she did not
        # order after the alert. `repeat_id` can't tell, her first order has it.
        ~db.query(ProductOrderEvent)
        .filter(
            ProductOrderEvent.order_id == ProductOrder.id,
            ProductOrderEvent.from_status.is_(None),
            ProductOrderEvent.actor == "system",
        )
        .exists(),
    )
    return [(user_id, created_at) for user_id, created_at in rows]


def _with_results(
    post: ProducerPost, sent_to: dict[Any, datetime], orders: Any
) -> OwnerPostOut:
    out = OwnerPostOut.model_validate(post)
    if not sent_to:
        return out
    out.alerted = len(sent_to)
    ordered = {
        user_id
        for user_id, ordered_at in orders
        if user_id in sent_to
        and sent_to[user_id] <= ordered_at < sent_to[user_id] + _ORDERED_WITHIN
    }
    # The owner sees who orders: a count that moves by one with an order names
    # the follower. So it shows once, when everyone's week is over, and a small
    # one (zero included) not at all. A 7-day update is gone by then.
    week_over = max(sent_to.values()) + _ORDERED_WITHIN <= utc_now()
    if week_over and len(ordered) >= RARE_BELOW:
        out.ordered_after = len(ordered)
    return out


def fire_new_post_alert(
    background_tasks: BackgroundTasks, db: Session, producer: Any, post: ProducerPost
) -> None:
    """Tell the people who saved the business, through the same bell as a new
    product or event (MEH-4569, Sapir 10/12: one place, not a second one).
    The caps per (user, business) apply inside fire_alerts: 24 hours
    over every alert type (MEH-1338) and a week over updates (MEH-4467), so
    three posts in one week send one message."""
    # REUSES: services/content_publish.py _fire_new_recipe_alert — lazy import
    # + BackgroundTasks fan-out; fire_alerts is fail-open end to end.
    from app.routers.alerts import fire_alerts

    content = post_alert(producer, post)
    if content is not None:
        background_tasks.add_task(
            fire_alerts, db, cast(UUID, post.producer_id), "new_post", content
        )


def post_alert(producer: Any, post: ProducerPost) -> "AlertContent | None":
    """What the alert of this post says; None when nobody is to be sent to it."""
    from app.routers.alerts import AlertContent

    # MEH-2572: the page does not show this post, so nobody is sent to it.
    if kashrut_gated(producer) and text_claims(str(post.body)):
        return None
    name = str(producer.name or "")
    slug = getattr(producer, "slug", None)
    return AlertContent(
        title=f"עדכון חדש מ{name}" if name else "עדכון חדש מבית העסק",
        body=_first_line_preview(str(post.body)),
        url=f"/{slug}#section-posts" if slug else f"/producer/{post.producer_id}",
        post_id=cast(UUID, post.id),
    )


_PREVIEW_CHARS = 120


def _first_line_preview(body: str) -> str:
    """The first line of the post, short enough for a push notification."""
    first = body.strip().splitlines()[0] if body.strip() else ""
    if len(first) <= _PREVIEW_CHARS:
        return first
    return first[: _PREVIEW_CHARS - 1].rstrip() + "…"
