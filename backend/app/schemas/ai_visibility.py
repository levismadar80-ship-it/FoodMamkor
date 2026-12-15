"""AI-visibility test: the request body of POST /admin/ai-visibility/runs (ADR-006 R1)."""

from typing import Annotated

from pydantic import BaseModel, Field

from app.services.ai_visibility_runner import MAX_BUSINESSES, MAX_REPEATS


class RunRequest(BaseModel):
    """Up to MAX_BUSINESSES business slugs, each asked MAX_REPEATS times at most."""

    slugs: list[Annotated[str, Field(max_length=120)]] = Field(
        min_length=1, max_length=MAX_BUSINESSES
    )
    repeats: int = Field(default=2, ge=1, le=MAX_REPEATS)
