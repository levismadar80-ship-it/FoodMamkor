# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (assistant owner tools PR)
"""
Module:   owner_assistant_tools
Purpose:  The owner MCP tools (services/mcp_owner_tools.py) as a second door:
          the dashboard assistant reads her page with them, and asks for a
          change with them. A change is only ever a preview here; it is applied
          when the owner presses the confirm button (POST /chat/owner/confirm),
          never by the model.
Touches:  through the tool handlers: her producer row and what hangs off it
          (products, events, orders, ...), read on a preview, written on a
          confirm. Nothing of its own.
Does NOT: check who she is (routers/chat_owner.py, require_producer), talk to
          the model (routers/chat_owner_tools.py), or validate a change (each
          tool does, with the same rules as the dashboard's own routes).
Related:  services/mcp_owner_page_writes.py `_page_preview` (the preview and
          its confirm_token) · services/mcp_confirm_token.py · docs/MCP.md.
History:  MEH-2109 (20/12/2026): one engine, two doors (Sapir 13/12, «מאשרת
          הכל»: the assistant gets the same owner tools, preview + confirm).

# DO NOT let the model send confirm or confirm_token — MEH-2109: the owner's
# button is the only yes. The schemas the model sees have neither, and
# preview() strips them before any handler runs.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any, cast

from sqlalchemy.orm import Session

from app.models import Producer, User
from app.services.ai_text import clean_for_reader
from app.services.mcp_owner_tools import OWNER_SERVER, TOOLS, OwnerContext
from app.services.mcp_protocol import ToolCrash, call_tool

# The dashboard is her own signed-in session: it may read and write her page.
DASHBOARD_SCOPE = "business:read business:write"
_CONFIRM_KEYS = ("confirm", "confirm_token")
# A tool result handed back to the model is cut at this many characters.
RESULT_MAX = 12_000

READ_TOOLS = frozenset(
    t["name"] for t in TOOLS if t.get("annotations", {}).get("readOnlyHint")
)
WRITE_TOOLS = frozenset(t["name"] for t in TOOLS) - READ_TOOLS

_DASHBOARD_NEXT_STEP = (
    "The owner now sees this change in the chat with a button to apply it. "
    "In your reply, tell her in plain words, in her language, exactly what "
    "will change (before and after). Do not call this tool again: she applies "
    "it with the button, or asks you for something else."
)


@dataclass(frozen=True)
class _DashboardGrant:
    """Stands where an OAuth grant stands: the id the confirm token is
    signed with. A string, so a token from an MCP connection (an integer
    grant id) never passes here, and the other way round."""

    id: str
    scope: str = DASHBOARD_SCOPE


@dataclass(frozen=True)
class _DashboardSession:
    grant: _DashboardGrant
    user: User
    producer: Producer

    def has_scope(self, scope: str) -> bool:
        return scope in self.grant.scope.split()


@dataclass
class PendingChange:
    """A preview waiting for her button."""

    tool: str
    arguments: dict[str, Any]
    confirm_token: str


def dashboard_context(db: Session, user: User, producer: Producer) -> OwnerContext:
    # token_version is in the id: signing out everywhere voids open previews.
    grant = _DashboardGrant(id=f"dashboard:{user.id}:{user.token_version or 0}")
    session = _DashboardSession(grant=grant, user=user, producer=producer)
    return OwnerContext(db=db, session=cast(Any, session))


def _schema_for_model(schema: dict[str, Any]) -> dict[str, Any]:
    props = {
        k: v
        for k, v in (schema.get("properties") or {}).items()
        if k not in _CONFIRM_KEYS
    }
    out = {**schema, "properties": props}
    if "required" in schema:
        out["required"] = [r for r in schema["required"] if r not in _CONFIRM_KEYS]
    return out


def model_tools() -> list[dict[str, Any]]:
    """The owner tools in the Messages API shape. The last one carries the
    cache mark, so the long list is paid in full once per cache window."""
    out: list[dict[str, Any]] = []
    for tool in TOOLS:
        description = str(tool.get("description", ""))
        if tool["name"] in WRITE_TOOLS:
            description += (
                " In this dashboard, call it once: it returns a preview and the "
                "owner applies it with a button. Never pass confirm."
            )
        out.append(
            {
                "name": tool["name"],
                "description": description,
                "input_schema": _schema_for_model(tool["inputSchema"]),
            }
        )
    if out:
        out[-1]["cache_control"] = {"type": "ephemeral"}
    return out


def _payload(result: dict[str, Any]) -> tuple[dict[str, Any], bool]:
    if not result.get("isError") and isinstance(result.get("structuredContent"), dict):
        return result["structuredContent"], False
    try:
        text = result["content"][0]["text"]
        data = json.loads(text)
    except (KeyError, IndexError, TypeError, ValueError):
        data = {"error": "unreadable tool result"}
    return (data if isinstance(data, dict) else {"result": data}), bool(
        result.get("isError")
    )


def _call_tool(
    ctx: OwnerContext, name: str, arguments: dict[str, Any]
) -> tuple[dict[str, Any], bool]:
    try:
        return _payload(call_tool(OWNER_SERVER, ctx, name, arguments))
    except ToolCrash:
        return {
            "error": "This tool failed. Ask her to try again later.",
            "crashed": True,
        }, True


# What the model words for the page. Names, ids, hours and links go through as
# she gave them.
_PROSE_KEYS = {
    "title", "description", "short_description", "owner_bio", "storage_info",
    "requirements", "instructions", "ingredients", "item_description", "reason",
    "fulfillment_note", "pickup_note", "delivery_note", "note", "reply",
    "question", "answer", "text",
}  # fmt: skip


def _clean_prose(key: str, value: Any) -> Any:
    """MEH-3652: her page never reads as written by AI. Before the preview, so
    the confirm token and the button carry the same words."""
    if key in _PROSE_KEYS and isinstance(value, str):
        return clean_for_reader(value)
    return value


def run_for_model(
    ctx: OwnerContext, name: str, arguments: Any
) -> tuple[str, bool, PendingChange | None]:
    """One tool call the model made: the text it reads back, whether it is an
    error, and the change waiting for her button (a write's preview)."""
    if name not in READ_TOOLS and name not in WRITE_TOOLS:
        return json.dumps({"error": f"unknown tool {name}"}), True, None
    args = {
        k: _clean_prose(k, v)
        for k, v in (arguments if isinstance(arguments, dict) else {}).items()
        if k not in _CONFIRM_KEYS
    }
    payload, is_error = _call_tool(ctx, name, args)
    change: PendingChange | None = None
    token = payload.get("confirm_token")
    if name in WRITE_TOOLS and not is_error and isinstance(token, str):
        change = PendingChange(tool=name, arguments=args, confirm_token=token)
        # next_step first: it is the part the model must not lose.
        payload = {
            "next_step": _DASHBOARD_NEXT_STEP,
            **{
                k: v
                for k, v in payload.items()
                if k not in ("confirm_token", "next_step")
            },
        }
    text = _fit(_without_customer_text(payload))
    if change is not None and text == _TOO_LONG:
        # The model could not describe it, so she must not get a button for it.
        return _TOO_LONG_CHANGE, True, None
    return text, is_error, change


# Privacy (PR 6979 review, 21/12): the dashboard chat has no connect-and-consent
# step like the AI connector (ai_connect section), so what a customer typed
# about herself never reaches the model from here: her name, her order note
# and the note on each line. The owner reads them on the order card
# (dashboard_url); the connector, behind its consent screen, still returns
# them. The owner's internal order note is hidden too: the privacy notice says
# it may hold a customer's allergy. A proposal's note (what she tells the
# customer) stays.
_CUSTOMER_KEYS = frozenset({"customer_name", "customer_note", "owner_note"})
_HIDDEN = "Not shown in this chat. The owner sees it on the order card."


def _without_customer_text(value: Any, key: str | None = None) -> Any:
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            if k in _CUSTOMER_KEYS and v:
                out[k] = _HIDDEN
            elif k == "note" and key == "items" and v:
                out[k] = _HIDDEN
            else:
                out[k] = _without_customer_text(v, k)
        return out
    if isinstance(value, list):
        return [_without_customer_text(v, key) for v in value]
    return value


_TOO_LONG = json.dumps({"truncated": True, "error": "The result is too long to show."})
_TOO_LONG_CHANGE = json.dumps(
    {
        "error": "This change is too long to show her. Do it in smaller parts, or she does it in the dashboard."
    }
)


def _fit(payload: dict[str, Any]) -> str:
    """The result as JSON text under RESULT_MAX that still parses: the longest
    list loses its tail items until it fits, and `truncated` says so. A cut
    string would be broken JSON the model might read as the whole answer."""
    text = json.dumps(payload, ensure_ascii=False, default=str)
    shrunk = dict(payload)
    while len(text) > RESULT_MAX:
        lists = [k for k, v in shrunk.items() if isinstance(v, list) and len(v) > 1]
        if not lists:
            return _TOO_LONG
        longest = max(
            lists,
            key=lambda k: len(json.dumps(shrunk[k], ensure_ascii=False, default=str)),
        )
        shrunk[longest] = shrunk[longest][: len(shrunk[longest]) // 2]
        shrunk["truncated"] = True
        text = json.dumps(shrunk, ensure_ascii=False, default=str)
    return text


def apply_change(
    ctx: OwnerContext, tool: str, arguments: dict[str, Any], token: str
) -> tuple[dict[str, Any], bool]:
    """Her button: the same tool, the same arguments, confirm=true and the
    preview's token. The tool re-checks everything and refuses a stale one."""
    if tool not in WRITE_TOOLS:
        return {"error": "not a change"}, True
    args = {k: v for k, v in arguments.items() if k not in _CONFIRM_KEYS}
    return _call_tool(ctx, tool, {**args, "confirm": True, "confirm_token": token})
