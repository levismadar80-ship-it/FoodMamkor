"""
Module:   mcp_paging
Purpose:  One way for every MCP list tool to page: an `offset` argument and a
          `next_offset` answer, so an agent can see every row a visitor sees.
Does NOT: run queries or choose page sizes (each tool keeps its own limit).
Related:  services/mcp_directory.py, services/mcp_activities.py,
          services/mcp_customer_orders.py, services/mcp_owner_orders.py;
          tests/test_meh2109_mcp_output_docs.py (every tool with a limit must
          page this way).
History:  MEH-2109, 08/12/2026: search returned 20 of 29 businesses with no
          next page, so an agent never saw nine of them. MEH-4548, 10/12/2026:
          `cursor` / `next_cursor` on search_businesses, the GET /producers cursor.
"""

from datetime import datetime
from typing import Any

from fastapi import HTTPException

from app.services import list_cursor

OFFSET_MAX = 1000

OFFSET_SCHEMA: dict[str, Any] = {
    "type": "integer",
    "minimum": 0,
    "maximum": OFFSET_MAX,
    "description": "Skip this many results: pass next_offset from the previous call to get the next page.",
}

NEXT_OFFSET_DOC = (
    "Pass as offset to get the next page; null when this page is the last. "
    "total counts every match, not only this page."
)


def offset_of(arguments: dict[str, Any]) -> int:
    # Late import: mcp_directory imports this module.
    from app.services.mcp_directory import ToolInputError

    value = arguments.get("offset", 0)
    if isinstance(value, bool) or not isinstance(value, int) or value < 0:
        raise ToolInputError("offset must be a whole number, 0 or more.")
    return min(value, OFFSET_MAX)


CURSOR_SCHEMA: dict[str, Any] = {
    "type": "string",
    "maxLength": 200,
    "description": (
        "Pass next_cursor from the previous call to get the next page. Unlike offset, "
        "a business that joins while you page does not repeat a row. Use cursor or offset, not both."
    ),
}

NEXT_CURSOR_DOC = (
    "Pass as cursor to get the next page, pinned to the moment of the first page; "
    "null when this page is the last."
)


def cursor_of(arguments: dict[str, Any]) -> tuple[int, datetime] | None:
    """MEH-4548: (offset, as_of) of a `cursor` argument, None when absent.

    The same cursor as GET /producers (services/list_cursor.py), so an agent
    can move between the API and the MCP server mid-walk.
    """
    from app.services.mcp_directory import ToolInputError

    value = arguments.get("cursor")
    if value is None:
        return None
    if "offset" in arguments:
        raise ToolInputError("Use cursor or offset, not both.")
    if not isinstance(value, str) or len(value) > CURSOR_SCHEMA["maxLength"]:
        raise ToolInputError(
            "cursor must be the next_cursor string of the previous call."
        )
    try:
        offset, as_of = list_cursor.decode(value)
    except HTTPException:
        raise ToolInputError(
            "This cursor is not valid. Start again from the first page (no cursor)."
        ) from None
    if offset > OFFSET_MAX:
        # A GET /producers cursor may point past what this tool pages; clamping
        # would repeat rows (and loop at the edge), so it is refused.
        raise ToolInputError(
            f"This cursor points past result {OFFSET_MAX}, the most this tool pages. "
            "Narrow the search, or page the rest at GET /api/producers with the same cursor."
        )
    return offset, as_of


def next_cursor(offset: int, returned: int, total: int, as_of: datetime) -> str | None:
    end = next_offset(offset, returned, total)
    return None if end is None else list_cursor.encode(end, as_of)


def next_offset(offset: int, returned: int, total: int) -> int | None:
    end = offset + returned
    return end if returned and end < total else None
