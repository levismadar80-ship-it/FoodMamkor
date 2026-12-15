"""MEH-4463: request and response of PUT /producers/me/dismissed-hints (ADR-006 R1)."""

from pydantic import BaseModel, Field, field_validator

from app.services.dismissed_hints import is_allowed_hint


class DismissHintIn(BaseModel):
    """MEH-4463: one tip, marked «לא רלוונטי לעסק שלנו» or brought back."""

    key: str = Field(..., max_length=40)
    dismissed: bool

    @field_validator("key")
    @classmethod
    def _known_key(cls, v: str) -> str:
        # Only keys the dashboard itself sends; a required checklist item is
        # never one (services/dismissed_hints.py). Unknown → 422, no copy:
        # the dashboard never sends one.
        if not is_allowed_hint(v):
            raise ValueError("unknown hint key")
        return v


class DismissHintOut(BaseModel):
    dismissed_hints: list[str]
    customer_questions_missing: list[str]
    customer_questions_asked: list[str] = []
