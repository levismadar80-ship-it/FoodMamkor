# guard-ok: new module; backend/pyproject.toml [tool.mypy].files is edit-denied for CC. mypy on it alone is clean
"""
Module:   seen
Purpose:  `seen`: the values an edit form was opened with, sent back with its
          save so the server can tell what somebody else changed meanwhile.
Does NOT: compare anything — services/edit_conflict.py does.
Related:  schemas/producer.py, catalog.py, events.py, experiences.py (the
          update shapes that mix it in) · frontend/lib/use-seen.js (the sender).
History:  MEH-3625.
"""

from typing import Any

from pydantic import BaseModel, Field, field_validator

# More keys than any edit form has; bounds what the comparison walks (MEH-3022).
MAX_SEEN_FIELDS = 100
# Deeper than any form's value; the comparison walks it recursively.
MAX_SEEN_DEPTH = 8


def _too_deep(value: Any) -> bool:
    level = [value]
    for _ in range(MAX_SEEN_DEPTH):
        level = [
            child
            for item in level
            if isinstance(item, (dict, list))
            for child in (item.values() if isinstance(item, dict) else item)
        ]
        if not level:
            return False
    return True


class SeenMixin(BaseModel):
    # exclude=True: never in model_dump(), so no writer that loops over the
    # payload (setattr) can mistake it for a column.
    # Left out = no comparison: the owner MCP tools and one-field toggles save
    # as they always did.
    seen: dict[str, Any] | None = Field(default=None, exclude=True)

    @field_validator("seen")
    @classmethod
    def _bounded(cls, v: dict[str, Any] | None) -> dict[str, Any] | None:
        if v is not None and len(v) > MAX_SEEN_FIELDS:
            raise ValueError("יותר מדי שדות בבקשה")
        if v is not None and _too_deep(v):
            raise ValueError("יותר מדי שדות בבקשה")
        return v
