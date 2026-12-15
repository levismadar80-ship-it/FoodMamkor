"""Request body of POST /admin/ai-visibility/runs (ADR-006: schemas live here,
not in routers). Limits mirror services/ai_visibility_runner."""

from pydantic import BaseModel, Field

from app.services.ai_visibility_runner import MAX_BUSINESSES, MAX_REPEATS


class AiVisibilityRunRequest(BaseModel):
    slugs: list[str] = Field(min_length=1, max_length=MAX_BUSINESSES)
    repeats: int = Field(default=2, ge=1, le=MAX_REPEATS)
