# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (customer details PR)
"""
Module:   mcp_customer_details
Purpose:  What an owner's AI tools say about her customers. A customer's name
          and what she wrote on an order leave only through a connection the
          owner allowed («customer details», on the consent page or in her
          settings); any other answer says they are hidden, and where the
          switch is.
Touches:  nothing: it filters the answers of the owner tools.
Does NOT: hold the switch (oauth_grants.customer_details_since, written by
          services/oauth_connections.py), or hide phones and streets: no owner
          tool returns them at all.
Related:  services/mcp_owner_tools.py (wraps every handler with `guarded`) ·
          services/owner_assistant_tools.py (the dashboard chat, which has no
          consent step and so never gets them) · docs/MCP.md «Customer details».
History:  refs MEH-2109. The dashboard chat hid them from 21/12/2026 (PR 6979);
          every connection since 27/12/2026 (Sapir «מאשרת»).

# DO NOT hide in single tools — MEH-2109: a new order tool that forgets would
# send names to an AI company. `guarded` wraps the whole handler table.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Callable

from app.services.mcp_directory import site_url
from app.utils.clock import ISRAEL_TZ

Handler = Callable[[Any, dict[str, Any]], dict[str, Any]]

SWITCH_URL = "settings?tab=security"
# /privacy tells customers their name can reach a business's AI list only for
# orders from this day (privacy.sections.data.items.ai_connect); the two change
# together, and the date is never earlier than the release that carries it.
CUSTOMER_LIST_FROM = datetime(2027, 1, 15, tzinfo=ISRAEL_TZ)

# A gift names a third person, and its greeting is the customer's words.
_CUSTOMER_KEYS = frozenset(
    {"customer_name", "customer_note", "gift_recipient_name", "gift_message"}
)
# The owner's own note on an order may hold a customer's allergy (/privacy):
# it stays in the dashboard whatever the switch says.
_ALWAYS_HIDDEN = frozenset({"owner_note"})
OWNER_NOTE_HIDDEN = "Not shown here. The owner sees it on the order card."
_AGAIN = "Hidden (as above)."
DASHBOARD_HIDDEN = "Not shown in this chat. The owner sees it on the order card."


def switched_off_text() -> str:
    return (
        "Hidden: the owner has not let this app see customer details. She can "
        f"switch it on for this app at {site_url(SWITCH_URL)}, or see them in "
        "the dashboard."
    )


def _hide(value: Any, hidden: list[str] | None, parent: str | None = None) -> Any:
    """`hidden` is what stands in place of a customer's words, None shows them:
    the whole reason the first time, two words after it, so a page of orders
    does not repeat it fifty times."""
    if isinstance(value, list):
        return [_hide(v, hidden, parent) for v in value]
    if not isinstance(value, dict):
        return value
    out: dict[str, Any] = {}
    for key, v in value.items():
        # The note on one line of an order is the customer's; a proposal's note
        # is what the owner told her.
        hers = key in _CUSTOMER_KEYS or (key == "note" and parent == "items")
        if v and key in _ALWAYS_HIDDEN:
            out[key] = OWNER_NOTE_HIDDEN
        elif v and hers and hidden is not None:
            out[key] = hidden.pop() if len(hidden) > 1 else hidden[0]
        else:
            out[key] = _hide(v, hidden, key)
    return out


def guarded(handler: Handler) -> Handler:
    def run(ctx: Any, arguments: dict[str, Any]) -> dict[str, Any]:
        reason = ctx.session.customer_details_hidden
        answer: dict[str, Any] = _hide(
            handler(ctx, arguments), None if reason is None else [_AGAIN, reason]
        )
        return answer

    return run
