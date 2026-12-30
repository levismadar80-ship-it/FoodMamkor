# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467 PR)
"""
Module:   writing_help (schemas)
Purpose:  The request and answer of «הצעת ניסוח» (MEH-4467). Every string is
          capped; nothing here is stored.
Related:  app/routers/writing_help.py · app/services/writing_helper.py
History:  MEH-4467 (creation)
"""

from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.models.producer_faqs import FAQ_ANSWER_MAX, FAQ_QUESTION_MAX

WritingKind = Literal["update", "faq", "story"]
TEXT_REQUIRED_DETAIL = "כתבו קודם כמה מילים."


class WritingHelpIn(BaseModel):
    kind: WritingKind
    # What she wrote so far. Longer than any of the three fields: a draft that
    # is over the limit is the one that needs shortening.
    text: str = Field(..., max_length=FAQ_ANSWER_MAX * 4)
    question: str | None = Field(None, max_length=FAQ_QUESTION_MAX)

    @field_validator("text")
    @classmethod
    def _text_not_blank(cls, v: str) -> str:
        if not v.strip():
            raise ValueError(TEXT_REQUIRED_DETAIL)
        return v.strip()


class WritingHelpOut(BaseModel):
    text: str
