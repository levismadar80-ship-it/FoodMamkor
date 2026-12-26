# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   producer_faqs (schemas)
Purpose:  Request and response shapes for the questions and answers a business
          writes (MEH-3506). One input shape for create and edit: both texts
          always arrive, so they are always checked as a pair.
Does NOT: moderate the text (routers/producer_faqs.py runs the AI check).
Related:  app/models/producer_faqs.py (the two lengths, the DB CHECKs).
History:  MEH-3506 (creation).
"""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.limits import MAX_FAQS
from app.models.producer_faqs import FAQ_ANSWER_MAX, FAQ_QUESTION_MAX
from app.schemas.seen import SeenMixin
from app.services.sanitization import sanitize_text
from app.services.unanswered_topics import Topic


def _faq_text(value: str, cap: int, empty: str) -> str:
    # REUSES: app/schemas/producer_posts.py _clean_body — markup first, then
    # the length on what is left, so "<b></b>" is empty and not 7 characters.
    clean = (sanitize_text(value, max_length=cap * 4) or "").strip()
    if not any(ch.isalnum() for ch in clean):
        raise ValueError(empty)
    if len(clean) > cap:
        raise ValueError(f"אפשר לכתוב עד {cap} תווים")
    return clean


class ProducerFaqIn(BaseModel):
    # max_length is a ceiling for the raw input; the validators hold the cap.
    question: str = Field(..., min_length=1, max_length=FAQ_QUESTION_MAX * 4)
    answer: str = Field(..., min_length=1, max_length=FAQ_ANSWER_MAX * 4)

    @field_validator("question")
    @classmethod
    def _clean_question(cls, value: str) -> str:
        # One line: it is the button that opens the answer.
        return " ".join(_faq_text(value, FAQ_QUESTION_MAX, "צריך לכתוב שאלה").split())

    @field_validator("answer")
    @classmethod
    def _clean_answer(cls, value: str) -> str:
        return _faq_text(value, FAQ_ANSWER_MAX, "צריך לכתוב תשובה")


class ProducerFaqEditIn(SeenMixin, ProducerFaqIn):
    """An edit also says what the form was opened with (MEH-3625)."""


class ProducerFaqNewIn(ProducerFaqIn):
    # The topic she tapped «הוספת תשובה» on; saving the answer clears its count.
    topic: Topic | None = None


class UnansweredTopicOut(BaseModel):
    """A topic the chat could not answer, and how many times it was asked."""

    topic: str
    asked: int


class FaqConflictOut(BaseModel):
    """An answer that contradicts the page, and what about
    (services/faq_page_check.py SUBJECTS)."""

    id: UUID
    subject: str


class SiteFaqOut(BaseModel):
    """A question found on the business's own website, not saved yet."""

    model_config = ConfigDict(from_attributes=True)

    question: str
    answer: str
    shortened: bool  # the site's own answer is longer


class SiteFaqsOut(BaseModel):
    """services/faq_site_import.py Status says why the list is empty."""

    status: Literal["found", "none", "all_here", "unread"]
    items: list[SiteFaqOut] = Field(default_factory=list, max_length=MAX_FAQS)


class ProducerFaqOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    question: str
    answer: str
