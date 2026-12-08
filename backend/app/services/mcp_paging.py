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
          next page, so an agent never saw nine of them.
"""

from typing import Any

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


def next_offset(offset: int, returned: int, total: int) -> int | None:
    end = offset + returned
    return end if returned and end < total else None
