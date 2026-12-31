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
          only that they exist. First a tool (read_guide).
          27/12 — the model often skipped the tool and answered without the
          guide (post-deploy checks on staging, twice). All the guides are
          some 31,000 characters, far under the 200,000 tokens where Anthropic
          advises putting a knowledge base in the cached prompt instead of a
          retrieval step (contextual retrieval, 2024): they are in the prompt
          now (`prompt_block`), the model names the guide it used with a tag
          from a closed list, and the code checks it and adds the link.
          28/12 — two answers of 21 still came without a tag: the tag is now
          asked for on every answer («none» included), and one that has no tag
          at all is asked for it once (owner_assistant_turn).
          28/12 — a question on the QR card got the self-check guide, whose
          title («איפה העסק שלכם מופיע») sounds closer: the prompt says which
          guide covers it, and `right_guide` corrects that one mix-up.
          29/12 — the same with hiding a home address: the delivery-days guide
          covers it and its title does not say so (twice in a row on staging).
"""

from __future__ import annotations

import json
import re
from functools import cache
from pathlib import Path
from typing import Any

from app.owner_sections import SECTIONS

GUIDE_TOOL_NAME = "read_guide"
_FILE = Path(__file__).resolve().parent.parent / "data" / "chat_guides.json"


@cache
def _guides() -> dict[str, dict[str, str]]:
    with _FILE.open(encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return {g["key"]: g for g in data["guides"]}


def guide_tool(rescue_on: bool) -> dict[str, Any]:
    """The tool with today's guides; the surprise-bags one only while bags are on."""
    guides = _offered_guides(rescue_on)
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


def _offered_guide(key: Any, rescue_on: bool) -> dict[str, str] | None:
    """One guide by its key, only if it is offered today."""
    return next((g for g in _offered_guides(rescue_on) if g["key"] == key), None)


def read_guide(arguments: Any, rescue_on: bool) -> tuple[str, bool]:
    """The text the model reads back, and whether it is an error."""
    key = arguments.get("guide") if isinstance(arguments, dict) else None
    guide = _offered_guide(key, rescue_on)
    if guide is None:
        return json.dumps({"error": "unknown guide"}), True
    return json.dumps(
        {k: guide[k] for k in ("title", "path", "text")}, ensure_ascii=False
    ), False


LINK_LABEL = {"he": "המדריך המלא:", "en": "The full guide:"}
# The tag the model ends an answer with when a guide answered it: «[מדריך: key]».
_TAG = re.compile(r"\[\s*(?:מדריך|guide)\s*:\s*([A-Za-z_]+)\s*\]", re.IGNORECASE)
# Anything that looks like the tag goes, also a misspelt one, two keys in one,
# or one cut by the token limit at the end: it is never words for her.
_TAG_LIKE = re.compile(
    r"\[\s*(?:מדריך|guide)\s*:[^\]\n]*(?:\]|$)", re.IGNORECASE | re.MULTILINE
)


def _offered_guides(rescue_on: bool) -> list[dict[str, str]]:
    return [g for g in _guides().values() if "flag" not in g or rescue_on]


_TAB_PATHS = {name: path for _, path, name, _ in SECTIONS}
_TAB = re.compile(r'לשונית "([^"]+)"')


def _tabs_with_paths(text: str) -> str:
    """The guides name a dashboard tab («בלשונית «הזמנות»») and the assistant
    must write its path, which becomes a link: put the path beside the name,
    so an answer taken from a guide carries it (post-deploy checks, 27/12)."""

    def add(found: re.Match[str]) -> str:
        path = _TAB_PATHS.get(found[1])
        return f"{found[0]} ({path})" if path else found[0]

    return _TAB.sub(add, text)


# What a guide covers and its title does not say.
_ALSO = {
    "getting_found": "גם: כרטיס QR (ברקוד) להדפסה לדוכן, לאריזה ולמשלוח",
    "delivery_days": 'גם: איך מסתירים את הכתובת המדויקת של העסק ("דיוק: משוער")',
}


def _heading(guide: dict[str, str]) -> str:
    also = _ALSO.get(guide["key"])
    line = f"### {guide['key']} · {guide['title']} · {guide['path']}"
    return f"{line} · {also}" if also else line


def prompt_block(rescue_on: bool) -> str:
    """Every guide offered today, whole, for the cached part of the prompt."""
    parts = [
        f"{_heading(g)}\n{_tabs_with_paths(g['text'])}"
        for g in _offered_guides(rescue_on)
    ]
    return "**המדריכים לבעלי עסקים (מקור הכללים)**\n\n" + "\n\n".join(parts)


def has_tag(text: str) -> bool:
    """True when the model named a guide, or said that none fits."""
    return _TAG.search(text) is not None


def take_tags(text: str, rescue_on: bool) -> tuple[str, list[str]]:
    """The answer without its guide tags, and the paths of the guides they
    name. A key that is not a guide offered today (a wrong one, «none», the
    surprise bags while they are off) is dropped, never turned into a link."""
    paths = [
        g["path"]
        for key in _TAG.findall(text)
        if (g := _offered_guide(key, rescue_on)) is not None
    ]
    return _TAG_LIKE.sub("", text).rstrip(), paths


# Not \b: a Hebrew prefix («הQR») is a word character too. Before «בר קוד» only
# a prefix: «כבר קודם» is not a barcode.
_QR = re.compile(
    r"(?<![A-Za-z])QR(?![A-Za-z])|(?<![א-ת])[ובהלמש]{0,3}בר[\s-]?קוד(?:ים)?(?![א-ת])"
    r"|bar[\s-]?code|שלט לסריקה",
    re.IGNORECASE,
)
# A question the card's guide does not answer: a code to pay with, the barcode
# of a product, or where the business shows up, which is the self-check itself.
_NOT_THE_CARD = re.compile(
    r"שי?ל(?:ם|מ(?!ה(?!\w)))|תשלו[מם]|אשראי|פייבוקס|(?<!\w)[ובהלמש]{0,2}ביט(?!\w)"
    r"|כסף|העבר[הת]|\b(?:pay\w*|bit|credit|money|transfer)\b"
    r"|קוד\s+(?:ל|של\s+)ה?מוצר|למוצר(?:(?!למוצר)\w)*+\s+בר[\s-]?קוד|מק[\"״]ט|\bsku\b"
    r"|products?\s+bar[\s-]?code|bar[\s-]?code\s+(?:for|of|to)\s+(?:\w+\s+)?product"
    r"|(?:עסק|חנות)(?:(?!עסק|חנות)\w)*+\s++(?:\w++\s++)?מופיע"
    r"|\b(?:business|shop|store)\s+(?:\w+\s+)?(?:appear|show|listed)",
    re.IGNORECASE,
)


def _asks_for_qr_card(asked: str) -> bool:
    return bool(_QR.search(asked)) and not _NOT_THE_CARD.search(asked)


# «I bake at home and don't want my exact address seen»: an address, and a word
# for keeping it from sight.
_ADDRESS = re.compile(r"כתובת|איפה אני גר|\baddress\b|where I live", re.IGNORECASE)
_KEPT_FROM_SIGHT = re.compile(
    r"הסתר|הסתיר|להסתיר|מסתיר|מוסתר|משוער|חוסי|לחשוף|חשופ"
    r"|(?:לא|בלי)\s+(?:\w+\s+){0,2}?ש?(?:ירא|יופיע|תופיע|רוא|להציג|להראות|לפרסם)"
    r"|\b(?:hid(?:e|den|ing)|private|approximate)\b"
    r"|\b(?:don't|do not|without|not)\s+(?:\w+\s+){0,5}?(?:see|show|seen|shown|showing)\b",
    re.IGNORECASE,
)
# These have an address of their own, and a guide of their own that says who sees it.
_OTHER_ADDRESS = re.compile(
    r"סדנ|אירוע|סל(?:י|ים)?\s+הפתעה|קבוצ\w*\s+רכישה|לקוח|קונה|מייל"
    r"|\b(?:workshops?|events?|bags?|group buys?|customers?'?s?|buyers?'?s?|e-?mail)\b",
    re.IGNORECASE,
)


def _asks_to_hide_address(asked: str) -> bool:
    return bool(
        _ADDRESS.search(asked)
        and _KEPT_FROM_SIGHT.search(asked)
        and not _OTHER_ADDRESS.search(asked)
    )


# A question, the guide the model names for it, and the one that covers it.
_MIX_UPS = (
    (_asks_for_qr_card, "self_check", "getting_found"),
    (_asks_to_hide_address, "getting_found", "delivery_days"),
)


def right_guide(
    paths: list[str], texts: list[str], asked: str
) -> tuple[list[str], list[str]]:
    """The guides the model named and its words, with the two known mix-ups
    corrected: a guide that says nothing of the subject gives way to the one
    that does. A link to the wrong one in the words is corrected with the tag,
    unless the answer names the right guide too: then the model told them
    apart. Any other guide, question, and no guide, stay as said."""
    for asks, wrong_key, right_key in _MIX_UPS:
        wrong, right = _guides()[wrong_key], _guides()[right_key]
        if wrong["path"] not in paths or not asks(asked):
            continue
        if right["path"] not in paths and not any(right["path"] in t for t in texts):
            link = re.compile(re.escape(wrong["path"]) + r"(?![\w-])")
            texts = [
                link.sub(right["path"], t).replace(wrong["title"], right["title"])
                if link.search(t)
                else t
                for t in texts
            ]
        fixed = [right["path"] if p == wrong["path"] else p for p in paths]
        return list(dict.fromkeys(fixed)), texts
    return paths, texts


def guide_path(arguments: Any, rescue_on: bool) -> str | None:
    """The page of the guide a read_guide call asked for, if it is one."""
    key = arguments.get("guide") if isinstance(arguments, dict) else None
    guide = _offered_guide(key, rescue_on)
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
