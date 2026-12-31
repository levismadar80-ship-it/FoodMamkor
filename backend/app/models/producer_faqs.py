# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   producer_faqs (model)
Purpose:  A question and the answer to it that a business writes for its own
          page (MEH-3506): «יש חניה?», «אפשר להזמין עוגה לאירוע?». Shown under
          «שאלות נפוצות» and given to the site chat as data.
Touches:  DB table producer_faqs.
Does NOT: hold the questions a customer taps to send on WhatsApp
          (producers.custom_questions, no answer) or the page's automatic
          delivery and payment rows (WhatsAppQuestionChips.jsx builds them).
          Does NOT moderate: routers/producer_faqs.py runs the AI check first.
Related:  app/routers/producer_faqs.py · app/services/producer_faqs.py ·
          app/services/chat_business_context.py facts ·
          backend/alembic/versions/20261222_2200_b5d9f2c7a4e1_meh3506_producer_faqs.py
History:  MEH-3506 (creation).
"""

import uuid

from sqlalchemy import CheckConstraint, ForeignKey, Index, Text, text
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now
from datetime import datetime
from sqlalchemy.orm import Mapped, mapped_column

# Mirrored by the CHECKs below, the schema and the form's counters
# (scripts/shared_constants.py). The answer's cap keeps ten answers short
# enough for the chat prompt.
FAQ_QUESTION_MAX = 120
FAQ_ANSWER_MAX = 500


class ProducerFaq(Base):
    __tablename__ = "producer_faqs"
    __table_args__ = (
        CheckConstraint(
            "char_length(question) BETWEEN 1 AND 120",
            name="producer_faqs_question_length_check",
        ),
        CheckConstraint(
            "char_length(answer) BETWEEN 1 AND 500",
            name="producer_faqs_answer_length_check",
        ),
        # The page, the chat and the cap all read one business's rows.
        Index("ix_producer_faqs_producer_id", "producer_id"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    question: Mapped[str] = mapped_column(Text, nullable=False)
    answer: Mapped[str] = mapped_column(Text, nullable=False)
    producer_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime,
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=text("now()"),
    )
    created_at: Mapped[datetime] = mapped_column(
        UtcDateTime, nullable=False, default=utc_now, server_default=text("now()")
    )
