# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   producer_faqs (service)
Purpose:  One business's questions and answers, in the order they were written
          (MEH-3506): the one read the business page, the owner's dashboard,
          the cap and the site chat share.
Touches:  DB table producer_faqs (read).
Does NOT: write or moderate (routers/producer_faqs.py).
Related:  app/services/producer_detail.py detail_payload (the public page) ·
          app/routers/chat.py _business_context (the chat).
History:  MEH-3506 (creation).
"""

from typing import Any

from sqlalchemy.orm import Session

from app.models.producer_faqs import ProducerFaq
from app.schemas.producer_faqs import ProducerFaqOut
from app.services import unanswered_topics


def faqs_query(db: Session, producer_id: Any) -> Any:
    return (
        db.query(ProducerFaq)
        .filter(ProducerFaq.producer_id == producer_id)
        .order_by(ProducerFaq.created_at, ProducerFaq.id)
    )


def faqs_of(db: Session, producer_id: Any) -> list[ProducerFaqOut]:
    """Bounded by MAX_FAQS, which the create route enforces."""
    return [ProducerFaqOut.model_validate(row) for row in faqs_query(db, producer_id)]


def attach_faqs(db: Session, producer: Any) -> None:
    """Set the transients ProducerOwnerOut reads: `faqs`, and beside them the
    topics the chat could not answer (never on the public payload)."""
    producer.faqs = faqs_of(db, producer.id)
    producer.unanswered_topics = unanswered_topics.topics_of(db, producer.id)
