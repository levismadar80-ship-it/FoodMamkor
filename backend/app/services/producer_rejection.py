# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   producer_rejection
Purpose:  The words of a rejected business: the preset labels, and the admin's own words without them.
Does NOT: hold a route; routers/admin_decisions.py does.
Related:  backend/app/routers/admin_decisions.py.
History:  Moved out of routers/admin_decisions.py, unchanged, because other files use it too (MEH-4467).
"""

from app.services.producer_rejection_presets import PRODUCER_REJECTION_PRESETS


def owner_rejection_note(preset_key: str | None, composed: str | None) -> str | None:
    """The admin's own words out of the composed reason, or None.

    The owner's dashboard says the preset in the owner's words
    (`status.rejected.by_code`), so the label in front of the free text said
    the same thing twice. Undoes `_compose_rejection_reason`; text that does
    not start with its preset's label passes through whole.
    """
    label = PRODUCER_REJECTION_PRESETS.get(preset_key or "")
    if composed is None or label is None or preset_key == "other":
        return composed
    if composed == label:
        return None
    return composed.removeprefix(f"{label}: ")
