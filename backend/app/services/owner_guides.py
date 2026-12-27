# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (assistant reads the guides PR)
"""
Module:   owner_guides
Purpose:  The owner guides («מדריכים») as something the dashboard assistant can
          read: the list of titles, and one guide's full text when a question
          is on its subject.
Touches:  reads app/data/chat_guides.json (no DB, no network).
Does NOT: own the guides' words: messages/he.json and
          frontend/lib/owner-guides.js do. The JSON is generated from them by
          frontend/lib/chat-knowledge.js, and
          frontend/__tests__/ChatKnowledgeSync.test.js fails when it is stale.
Related:  services/owner_assistant.py (the prompt says when to read one) ·
          services/owner_assistant_turn.py (runs the tool).
History:  26/12 — Sapir: does the assistant know what the guides say? It knew
          only that they exist. A tool and not the prompt: all the guides are
          some 30,000 characters, and most questions need none of them.
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

GUIDE_TOOL_NAME = "read_guide"
_FILE = Path(__file__).resolve().parent.parent / "data" / "chat_guides.json"


@cache
def _guides() -> dict[str, dict[str, str]]:
    with _FILE.open(encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return {g["key"]: g for g in data["guides"]}


def guide_tool(rescue_on: bool) -> dict[str, Any]:
    """The tool with today's guides; the surprise-bags one only while bags are on."""
    guides = [g for g in _guides().values() if "flag" not in g or rescue_on]
    listed = "; ".join(f"{g['key']}: {g['title']}" for g in guides)
    return {
        "name": GUIDE_TOOL_NAME,
        "description": f"מחזיר את הטקסט המלא של מדריך אחד לבעלי עסקים. המדריכים: {listed}.",
        "input_schema": {
            "type": "object",
            "properties": {
                "guide": {"type": "string", "enum": [g["key"] for g in guides]}
            },
            "required": ["guide"],
            "additionalProperties": False,
        },
    }


def read_guide(arguments: Any) -> tuple[str, bool]:
    """The text the model reads back, and whether it is an error."""
    key = arguments.get("guide") if isinstance(arguments, dict) else None
    guide = _guides().get(key) if isinstance(key, str) else None
    if guide is None:
        return json.dumps({"error": "unknown guide"}), True
    return json.dumps(
        {k: guide[k] for k in ("title", "path", "text")}, ensure_ascii=False
    ), False


def guide_path(arguments: Any) -> str | None:
    """The page of the guide a read_guide call asked for, if it is one."""
    key = arguments.get("guide") if isinstance(arguments, dict) else None
    guide = _guides().get(key) if isinstance(key, str) else None
    return guide["path"] if guide else None


def with_guide_link(text: str, paths: list[str], label: str = "המדריך המלא:") -> str:
    """The answer, ending with the guide it was written from.

    The prompt asks the model to end with the guide's path, and on staging it
    often ended with a dashboard link instead (post-deploy golden checks,
    27/12): the link is added here, so it does not depend on the model.
    `label` is in her language (routers/chat_owner.py LINES); the path is
    the guide's canonical one.
    """
    if not paths or not text.strip() or any(p in text for p in paths):
        return text
    return f"{text.rstrip()}\n\n{label} {paths[0]}"
