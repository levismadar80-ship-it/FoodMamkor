"""
Module:   models.ai_visibility
Purpose:  One row per AI-visibility test run of one business: the customer
          questions we asked Gemini and Claude, what each answer said about
          the business, and the call counts the hard monthly limits read.
Touches:  Written by services/ai_visibility_runner.py only. Read by the
          owner's insights card (services/ai_visibility.latest_summary) and
          the admin trigger (routers/admin_ai_visibility.py).
Does NOT: hold anything per visitor. The answers are public AI output about
          a public business page.
History:  AI-visibility test for 10 businesses (Sapir, 13/12/2026: «לפתוח»).
"""

import uuid

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.dialects.postgresql import JSONB, UUID

from app.database import Base
from app.utils.clock import utc_now


AI_VISIBILITY_RUN_STATUSES = ("running", "done", "failed")


class AiVisibilityRun(Base):
    """`status`: AI_VISIBILITY_RUN_STATUSES, running → done | failed. `questions` is the list asked,
    `results` one record per question × model × repeat, `summary` what the
    owner's card shows. `gemini_calls` / `claude_calls` are real API calls
    made by this run; the monthly limits sum them (never an estimate)."""

    __tablename__ = "ai_visibility_runs"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    producer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("producers.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    status = Column(String(20), nullable=False, default="running")
    questions = Column(JSONB, nullable=False, default=list)
    results = Column(JSONB, nullable=False, default=list)
    summary = Column(JSONB, nullable=True)
    gemini_calls = Column(Integer, nullable=False, server_default="0", default=0)
    claude_calls = Column(Integer, nullable=False, server_default="0", default=0)
    error = Column(String(300), nullable=True)
    created_at = Column(DateTime, default=utc_now, nullable=False, index=True)
    # MEH-4460 base rule: every new table carries created_at and updated_at.
    updated_at = Column(DateTime, default=utc_now, onupdate=utc_now, nullable=False)
    finished_at = Column(DateTime, nullable=True)
