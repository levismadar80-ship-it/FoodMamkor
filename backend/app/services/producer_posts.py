"""
Module:   producer_posts (service)
Purpose:  Which of a business's updates are live, newest first (MEH-4569): the
          one read the business page, the owner's screen, the cap and the
          follower alert share.
Touches:  DB table producer_posts (read); BackgroundTasks (the follower alert).
Does NOT: write or moderate a post (routers/producer_posts.py) or delete
          expired rows (services/retention_purge.py).
Related:  app/services/producer_detail.py detail_payload (puts the live posts
          on the public page payload) · app/routers/alerts.py fire_alerts.
History:  MEH-4569 (creation).
"""

from datetime import datetime
from typing import Any, cast
from uuid import UUID

from fastapi import BackgroundTasks
from sqlalchemy.orm import Session

from app.models.producer_posts import ProducerPost
from app.schemas.producer_posts import ProducerPostOut
from app.services.kashrut_claim_words import kashrut_gated, text_claims
from app.utils.clock import utc_now


def live_posts_query(db: Session, producer_id: Any, now: datetime | None = None) -> Any:
    """Posts of one business that have not expired, newest first."""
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
    """What the cap counts: an expired post does not hold a slot."""
    return int(live_posts_query(db, producer_id).count())


def public_posts(db: Session, producer_id: Any) -> list[ProducerPostOut]:
    """The live posts the business page shows. Bounded by MAX_LIVE_POSTS,
    which the create route enforces on the same set."""
    return [
        ProducerPostOut.model_validate(p) for p in live_posts_query(db, producer_id)
    ]


def fire_new_post_alert(
    background_tasks: BackgroundTasks, db: Session, producer: Any, post: ProducerPost
) -> None:
    """Tell the people who saved the business, through the same bell as a new
    product or event (MEH-4569, Sapir 10/12: one place, not a second one).
    The MEH-1338 24-hour cap per (user, business, channel) applies inside
    fire_alerts, so three posts in a row send one message."""
    # REUSES: services/content_publish.py _fire_new_recipe_alert — lazy import
    # + BackgroundTasks fan-out; fire_alerts is fail-open end to end.
    from app.routers.alerts import AlertContent, fire_alerts

    # MEH-2572: the page does not show this post, so nobody is sent to it.
    if kashrut_gated(producer) and text_claims(str(post.body)):
        return
    name = str(producer.name or "")
    slug = getattr(producer, "slug", None)
    background_tasks.add_task(
        fire_alerts,
        db,
        cast(UUID, post.producer_id),
        "new_post",
        AlertContent(
            title=f"עדכון חדש מ{name}" if name else "עדכון חדש מבית העסק",
            body=_first_line_preview(str(post.body)),
            url=f"/{slug}#section-posts" if slug else f"/producer/{post.producer_id}",
        ),
    )


_PREVIEW_CHARS = 120


def _first_line_preview(body: str) -> str:
    """The first line of the post, short enough for a push notification."""
    first = body.strip().splitlines()[0] if body.strip() else ""
    if len(first) <= _PREVIEW_CHARS:
        return first
    return first[: _PREVIEW_CHARS - 1].rstrip() + "…"
