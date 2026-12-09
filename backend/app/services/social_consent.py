# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3326 PR). mypy run clean on it by hand.
"""
Module:   social_consent
Purpose:  Turn a business's consent to a post on Mehamakor's own Instagram
          and Facebook on or off (MEH-3326), from the four places that can:
          registration, the claim page, the owner's «עריכה» and the admin
          (a «כן» that came over WhatsApp).
Touches:  producers.social_consent_at / social_consent_source; social_posts
          (a queued post is cancelled when consent goes off).
Does NOT: make or publish a post (MEH-3327), or commit — the caller does.
Related:  backend/app/models/social_posts.py (SOCIAL_CONSENT_SOURCES) ·
          backend/app/routers/producer_social.py · docs/STATE_MACHINES.md
          «Social post».
History:  MEH-3326 (creation, 09/12/2026).
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import Producer
from app.models.social_posts import SOCIAL_CONSENT_SOURCES, SocialPost
from app.utils.clock import utc_now


def set_consent(db: Session, producer: Producer, *, on: bool, source: str) -> None:
    """On: stamp now and the source, unless consent is already on (the first
    «כן» is the one on record). Off: clear both and cancel the queued post,
    if any. A published post is never touched."""
    if source not in SOCIAL_CONSENT_SOURCES:
        raise ValueError(f"unknown consent source {source!r}")
    if on:
        if producer.social_consent_at is None:
            producer.social_consent_at = utc_now()
            producer.social_consent_source = source
        return
    producer.social_consent_at = None  # type: ignore[assignment]
    producer.social_consent_source = None  # type: ignore[assignment]
    if producer.id is None:
        return
    db.query(SocialPost).filter(
        SocialPost.producer_id == producer.id, SocialPost.status == "queued"
    ).update({SocialPost.status: "cancelled"}, synchronize_session=False)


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
