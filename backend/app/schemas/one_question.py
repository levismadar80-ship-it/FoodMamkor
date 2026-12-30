"""The one optional question at the end of a step (MEH-4467)."""

from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, Field

from app.services.sanitization import sanitize_text

ANSWER_MAX_LENGTH = 500


def _clean_answer(value: str) -> str:
    return (sanitize_text(value, max_length=ANSWER_MAX_LENGTH) or "").strip()


Answer = Annotated[
    str, Field(max_length=ANSWER_MAX_LENGTH), AfterValidator(_clean_answer)
]


class AnswerIn(BaseModel):
    place: Literal["shop_opened"]
    text: Answer = Field(min_length=1)
