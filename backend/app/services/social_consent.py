"""
Module:   social_consent
Purpose:  Turn a business's consent to a post on Mehamakor's own Instagram
          and Facebook on or off (MEH-3326), from the four places that can:
          registration, the claim page, the owner's «עריכה» and the admin
          (a «כן» that came over WhatsApp).
Touches:  producers.social_consent_at / social_consent_source; social_posts
          (a queued post is cancelled when consent goes off).
Does NOT: publish a post, or commit — the caller does. Turning consent on
          for a business already on the site queues its post (MEH-3327).
Related:  backend/app/models/social_posts.py (SOCIAL_CONSENT_SOURCES) ·
          backend/app/routers/producer_social.py · docs/STATE_MACHINES.md
          «Social post».
History:  MEH-3326 (creation, 09/12/2026) · MEH-3327 (queue on consent).
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.social_posts import SOCIAL_CONSENT_SOURCES, SocialPost
from app.services.social_post_queue import cancel_queued, queue_in_savepoint
from app.utils.clock import utc_now


def set_consent(db: Session, producer: Producer, *, on: bool, source: str) -> None:
    """On: stamp now and the source, unless consent is already on (the first
    «כן» is the one on record). Off: clear both and cancel the queued post,
    if any. A published post is never touched."""
    if source not in SOCIAL_CONSENT_SOURCES:
        raise ValueError(f"unknown consent source {source!r}")
    if on:
        if producer.social_consent_at is not None:
            return  # already on: saving «on» again queues nothing
        producer.social_consent_at = utc_now()
        producer.social_consent_source = source
        # MEH-3327: a business already on the site gets its post now; one
        # still in review gets it at approval. No-op for a new row (no id).
        if producer.id is not None:
            queue_in_savepoint(db, producer)
        return
    producer.social_consent_at = None  # type: ignore[assignment]
    producer.social_consent_source = None  # type: ignore[assignment]
    cancel_queued(db, producer.id)


def consent_if_ticked(
    db: Session, producer: Producer, *, ticked: bool, source: str
) -> None:
    """A ticked box turns consent on; an unticked one changes nothing (it is
    the absence of a «כן», not a «לא»)."""
    if ticked:
        set_consent(db, producer, on=True, source=source)


def consent_columns(on: bool, source: str) -> dict[str, object]:
    """The two columns for a NEW producer row (registration): set only on a
    ticked box, so an unticked or absent one stores no consent."""
    if not on:
        return {}
    if source not in SOCIAL_CONSENT_SOURCES:
        raise ValueError(f"unknown consent source {source!r}")
    return {"social_consent_at": utc_now(), "social_consent_source": source}


def has_queued_post(db: Session, producer: Producer) -> bool:
    return (
        db.query(SocialPost.id)
        .filter(SocialPost.producer_id == producer.id, SocialPost.status == "queued")
        .first()
        is not None
    )
