# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (assistant owner tools PR)
"""
Module:   owner_assistant_turn
Purpose:  One answer of the dashboard assistant when it uses the owner tools:
          the model reads her page with them (a few rounds), and at most one
          change comes back as a preview for her button.
Touches:  the Anthropic API (the client the router passes in); through
          services/owner_assistant_tools.py her page, read only.
Does NOT: apply a change (POST /chat/owner/confirm does, on her button), or
          turn the answer into a card (routers/chat_owner.py `_owner_answer`).
Related:  routers/chat_owner.py `owner_chat` · services/owner_assistant_tools.py.
History:  MEH-2109 (20/12/2026): the assistant gets the owner MCP tools.
          26/12/2026: it reads the owner guides (services/owner_guides.py).
"""

from __future__ import annotations

import json
import logging
from typing import Any

from sqlalchemy.orm import Session

from app.models import User
from app.services import ai_budget, owner_assistant, owner_guides
from app.services import owner_assistant_tools as tools
from app.services.chat_intent_router import log_cache_usage
from app.services.mcp_owner_tools import OwnerContext

logger = logging.getLogger(__name__)

# Rounds of tool use before the answer must be text: list, read one, preview.
MAX_ROUNDS = 4
_LOOP_TOOLS = tools.READ_TOOLS | tools.WRITE_TOOLS | {owner_guides.GUIDE_TOOL_NAME}
_ONE_CHANGE = json.dumps(
    {"error": "One change at a time: she answers the first one before the next."}
)


def _owner_tool_uses(response: Any) -> list[Any]:
    return [
        b for b in response.content if b.type == "tool_use" and b.name in _LOOP_TOOLS
    ]


def _has_other_tool(response: Any) -> bool:
    """A fill, a product read, a card or a note: the router answers those, and
    the API wants every tool_use answered, so the loop stops there."""
    return any(
        b.type == "tool_use" and b.name not in _LOOP_TOOLS for b in response.content
    )


def _results(
    ctx: OwnerContext,
    uses: list[Any],
    change: tools.PendingChange | None,
    rescue_on: bool,
) -> tuple[list[dict[str, Any]], tools.PendingChange | None]:
    out: list[dict[str, Any]] = []
    for use in uses:
        if use.name in tools.WRITE_TOOLS and change is not None:
            text, is_error, new = _ONE_CHANGE, True, None
        elif use.name == owner_guides.GUIDE_TOOL_NAME:
            text, is_error = owner_guides.read_guide(use.input, rescue_on)
            new = None
        else:
            text, is_error, new = tools.run_for_model(ctx, use.name, use.input)
        change = change or new
        out.append(
            {
                "type": "tool_result",
                "tool_use_id": use.id,
                "content": text,
                "is_error": is_error,
            }
        )
    return out, change


def run_turn(  # noqa: PLR0913 — the label is her language's, from the router
    client: Any,
    request: dict[str, Any],
    db: Session,
    user: User,
    messages: list[dict[str, Any]],
    answer_lang: str = "he",
    rescue_on: bool = False,
) -> tuple[Any, tools.PendingChange | None]:
    """The last model response and the change waiting for her button.
    `request` is every messages.create argument but `messages`."""
    convo = list(messages)
    change: tools.PendingChange | None = None
    ctx: OwnerContext | None = None
    guide_paths: list[str] = []
    response = client.messages.create(**request, messages=convo)
    for _ in range(MAX_ROUNDS):
        uses = _owner_tool_uses(response)
        if not uses or _has_other_tool(response) or not ai_budget.allow("fast"):
            break
        try:
            if ctx is None:
                producer = owner_assistant.load_owner_business(db, user)
                if producer is None:
                    break
                ctx = tools.dashboard_context(db, user, producer)
            results, change = _results(ctx, uses, change, rescue_on)
            # Only a guide that was read: the loop can stop before the tools run.
            guide_paths += [
                path
                for use in uses
                if use.name == owner_guides.GUIDE_TOOL_NAME
                and (path := owner_guides.guide_path(use.input, rescue_on))
            ]
        finally:
            # Nothing is written on a preview; give the connection back before
            # the next model call (the MEH-2886 pattern in database.py).
            db.rollback()
        convo += [
            {"role": "assistant", "content": response.content},
            {"role": "user", "content": results},
        ]
        extra: dict[str, Any] = {}
        if change is not None:
            # After a preview the answer is words: what changes, before and after.
            extra["tool_choice"] = {"type": "none"}
        response = client.messages.create(**request, **extra, messages=convo)
        if change is not None:
            break
    if change is not None:
        logger.info("owner chat change previewed: tool=%s", change.tool)
    elif not guide_paths:
        guide_paths = _ask_for_tag(client, request, convo, response, rescue_on)
    _end_with_guide(
        response,
        guide_paths,
        owner_guides.LINK_LABEL[answer_lang],
        rescue_on,
        asked=str(messages[-1]["content"]),
    )
    return response, change


# The answer is written; only its tag is missing. Room for the tag alone.
_TAG_TOKENS = 40
# A good answer is waiting: a slow tag is worth less than the answer now.
_TAG_TIMEOUT_S = 5.0
_TAG_QUESTION = (
    "חסרה השורה האחרונה של התשובה. כתבי רק אותה: [מדריך: key] של המדריך "
    "שהתשובה נמצאת בו, או [מדריך: none]."
)


def _ask_for_tag(
    client: Any,
    request: dict[str, Any],
    convo: list[dict[str, Any]],
    response: Any,
    rescue_on: bool,
) -> list[str]:
    """The guide of an answer in words that came with no tag, not even «none»
    (it happens, and a long answer can be cut before it): one short question
    on the same cached prompt. Her answer never waits on it failing: no tag
    then means no link, as before."""
    blocks = getattr(response, "content", None) or []
    text = "\n".join(b.text for b in blocks if b.type == "text").strip()
    if (
        not text
        or any(b.type == "tool_use" for b in blocks)
        or owner_guides.has_tag(text)
        or not ai_budget.allow("fast")
    ):
        return []
    try:
        # One attempt: the shared client retries, which would double the wait.
        bounded = client.with_options(max_retries=0, timeout=_TAG_TIMEOUT_S)
        named = bounded.messages.create(
            **{**request, "max_tokens": _TAG_TOKENS, "tool_choice": {"type": "none"}},
            messages=[
                *convo,
                {"role": "assistant", "content": text},
                {"role": "user", "content": _TAG_QUESTION},
            ],
        )
    except Exception as e:  # noqa: BLE001 — the answer is ready; only the link is lost
        logger.warning("owner chat guide tag failed: %s", e)
        return []
    log_cache_usage("chat_owner_tag", named)
    said = " ".join(b.text for b in named.content if b.type == "text")
    return owner_guides.take_tags(said, rescue_on)[1]


def _end_with_guide(
    response: Any, paths: list[str], label: str, rescue_on: bool, *, asked: str
) -> None:
    """An answer written from a guide ends with its link (owner_guides): the
    guides the model named with a tag, or read with the tool. The tags never
    reach her."""
    texts = [b for b in getattr(response, "content", None) or [] if b.type == "text"]
    found = list(paths)
    for block in texts:
        block.text, named = owner_guides.take_tags(block.text, rescue_on)
        found += named
    found, words = owner_guides.right_guide(found, [b.text for b in texts], asked)
    for block, text in zip(texts, words, strict=True):
        block.text = text
    # The tag can come as a block of its own, empty once it is taken: the link
    # goes on the last block that has words. No words at all, no link.
    worded = [b for b in texts if b.text.strip()]
    if found and worded:
        last = worded[-1]
        if not any(p in b.text for b in texts for p in found):
            last.text = owner_guides.with_guide_link(last.text, found, label)
