# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-4467)
"""
Module:   report_items
Purpose:  What a report is about: its page's path, and the status of an open one.
Does NOT: hold a route; routers/reports.py does.
Related:  backend/app/routers/reports.py.
History:  Moved out of routers/reports.py, unchanged, because other files use it too (MEH-4467).
"""

from typing import Any

from app.models import Producer

# MEH-1266: reports that admins still need to act on. Closed reports
# (resolved|dismissed) drop out of /admin/reports and every dashboard counter.
OPEN_STATUS = "open"


def item_path(kind: str, item_id: Any, producer: Producer | None) -> str | None:
    """The item's public page, for the admin list (frontend routes)."""
    if kind == "recipe":
        # The recipe page is slug-keyed; a slug-less business has no
        # addressable recipe page, so no link (same rule as
        # services/content_publish.py:_recipe_path).
        if producer is None or not producer.slug:
            return None
        return f"/{producer.slug}/recipes/{item_id}"
    return {
        "experience": f"/experiences/{item_id}",
        "event": f"/events/{item_id}",
        "group_buy": f"/group-buys/{item_id}",
    }[kind]
