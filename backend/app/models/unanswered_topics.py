# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   unanswered_topics (model)
Purpose:  How many times the site chat could not answer a question about one
          business, one row per business × Israel month × topic (MEH-3506), and
          about the site itself, one row per month × topic (MEH-4821).
Touches:  DB tables producer_unanswered_topics_monthly and
          site_unanswered_topics_monthly.
Does NOT: hold a question, a visitor or a time of day. A question can carry a
          name or a phone number, so only its topic, from a closed list, is kept.
Related:  app/services/unanswered_topics.py (the list, the only writer) ·
          app/models/analytics.py ProducerSearchTermMonthly (the same shape).
History:  MEH-3506 (creation); MEH-4821 (the site's own table).
"""

from sqlalchemy import Column, Date, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base
from app.models.utc_datetime import UtcDateTime
from app.utils.clock import utc_now


# DO NOT add the question's text or a per-visitor column (an IP, a user, a
#        session): the table is not personal data because it holds counts only.
class ProducerUnansweredTopicMonthly(Base):
    __tablename__ = "producer_unanswered_topics_monthly"

    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        primary_key=True,
    )
    month = Column(Date, primary_key=True)  # the first day of the Israel month
    # A key of services/unanswered_topics.TOPICS; a key that leaves the list
    # is ignored on read, so changing the list needs no migration.
    topic = Column(String(30), primary_key=True)
    asked = Column(Integer, nullable=False, server_default="0")
    created_at = Column(UtcDateTime, default=utc_now, nullable=False)
    updated_at = Column(UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False)


# DO NOT add the question's text or a per-visitor column here either.
class SiteUnansweredTopicMonthly(Base):
    __tablename__ = "site_unanswered_topics_monthly"

    month = Column(Date, primary_key=True)  # the first day of the Israel month
    # A key of services/unanswered_topics.SITE_TOPICS, read like the one above.
    topic = Column(String(30), primary_key=True)
    asked = Column(Integer, nullable=False, server_default="0")
    created_at = Column(UtcDateTime, default=utc_now, nullable=False)
    updated_at = Column(UtcDateTime, default=utc_now, onupdate=utc_now, nullable=False)
