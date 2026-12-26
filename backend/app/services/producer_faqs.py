# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   producer_faqs (service)
Purpose:  One business's questions and answers, in the order they were written
          (MEH-3506): the one read the business page, the owner's dashboard,
          the cap and the site chat share.
Touches:  DB table producer_faqs (read).
          Also which of them she has not gone over for half a year.
Does NOT: moderate or save a text (routers/producer_faqs.py).
Related:  app/services/producer_detail.py detail_payload (the public page) ·
          app/routers/chat.py _business_context (the chat) ·
          app/services/page_freshness.py (the monthly email shows the oldest).
History:  MEH-3506 (creation).
"""

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from sqlalchemy.orm import Session

from app.models.producer_faqs import ProducerFaq
from app.schemas.producer_faqs import ProducerFaqOut
from app.services import unanswered_topics
from app.utils.clock import utc_now

# An answer written, edited or confirmed this long ago is asked about again.
# Zendesk's and Document360's review reminders let a team pick; half a year is
# long enough not to nag and short enough to catch a price or a season.
FAQ_STALE_AFTER = timedelta(days=180)


def faqs_query(db: Session, producer_id: Any) -> Any:
    return (
        db.query(ProducerFaq)
        .filter(ProducerFaq.producer_id == producer_id)
        .order_by(ProducerFaq.created_at, ProducerFaq.id)
    )


def faqs_of(db: Session, producer_id: Any) -> list[ProducerFaqOut]:
    """Bounded by MAX_FAQS, which the create route enforces."""
    return [ProducerFaqOut.model_validate(row) for row in faqs_query(db, producer_id)]


def stale_query(db: Session, producer_id: Any, now: datetime | None = None) -> Any:
    """Her answers not gone over for FAQ_STALE_AFTER, the oldest first."""
    cutoff = (now or utc_now()) - FAQ_STALE_AFTER
    return (
        db.query(ProducerFaq)
        .filter(ProducerFaq.producer_id == producer_id, ProducerFaq.updated_at < cutoff)
        .order_by(ProducerFaq.updated_at, ProducerFaq.id)
    )


def confirm_faq(
    db: Session, producer_id: Any, faq_id: UUID, now: datetime | None = None
) -> bool:
    """She says the answer is still right: only its date moves. False when it
    is gone or another business's."""
    row = (
        db.query(ProducerFaq)
        .filter(ProducerFaq.id == faq_id, ProducerFaq.producer_id == producer_id)
        .first()
    )
    if row is None:
        return False
    row.updated_at = now or utc_now()  # type: ignore[assignment]
    db.commit()
    return True


def attach_faqs(db: Session, producer: Any) -> None:
    """Set the transients ProducerOwnerOut reads: `faqs`, and beside them, never
    on the public payload, which answers are old and the topics the chat could
    not answer."""
    producer.faqs = faqs_of(db, producer.id)
    producer.stale_faq_ids = [row.id for row in stale_query(db, producer.id)]
    producer.unanswered_topics = unanswered_topics.topics_of(db, producer.id)
