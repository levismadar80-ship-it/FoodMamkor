"""
Module:   chat_site_knowledge
Purpose:  Two prompt paragraphs built from what the site already says, not
          written by hand: the tools a business gets (the tool registry) and
          the questions and answers of /help and /help/cancel. A new tool or a
          corrected answer reaches the assistant by itself.
Touches:  reads app/data/chat_business_features.json and app/data/chat_faq.json
          (no DB, no network).
Does NOT: own the lists or their words: frontend/lib/business-features.js,
          lib/help-topics.js and messages/he.json do. Both files are generated
          by frontend/lib/chat-knowledge.js and chat-faq.js, and
          their tests (ChatKnowledgeSync, ChatFaqSync) fail when one is stale.
Related:  app/routers/chat.py (`_base_system_prompt`) · app/site_pages.py.
History:  20/11 — Sapir: «why join» answered from a fixed text that missed
          tools added since.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from functools import cache
from pathlib import Path
from typing import Any

_DATA = Path(__file__).resolve().parent.parent / "data"


@cache
def _load(name: str) -> dict[str, Any]:
    with (_DATA / name).open(encoding="utf-8") as fh:
        data: dict[str, Any] = json.load(fh)
    return data


def business_tools_section(flag_on: Callable[[str], bool]) -> str:
    """One line per group. A tool behind a switch (`flag`) is listed only
    while `flag_on(flag)` says the visitor can reach it."""
    lines = []
    for group in _load("chat_business_features.json")["groups"]:
        labels = [
            i["label"] for i in group["items"] if "flag" not in i or flag_on(i["flag"])
        ]
        if labels:
            lines.append(f"{group['label']}: " + "; ".join(labels) + ".")
    return (
        "**הכלים שבית עסק מקבל באתר**\n"
        "זו הרשימה המלאה והמעודכנת של הכלים, כפי שהיא מופיעה בעמוד /join. "
        "כשבית עסק שואל מה הוא מקבל או למה כדאי לו להצטרף, עני לפי הרשימה "
        "הזאת: בחרי את הכלים שהכי מתאימים לשאלה, אל תוסיפי כלים שאינם "
        "ברשימה, והפני לעמוד /join לרשימה המלאה. כל הכלים חינם בתקופת ההשקה.\n"
        + "\n".join(lines)
    )


def faq_section(flag_on: Callable[[str], bool]) -> str:
    """The help page's questions and answers, word for word. One behind a
    switch (`flag`) is left out while the visitor cannot reach the feature."""
    lines = [
        f"{i['q']} {i['a']}" + (f" ({i['path']})" if "path" in i else "")
        for i in _load("chat_faq.json")["items"]
        if "flag" not in i or flag_on(i["flag"])
    ]
    return (
        "**שאלות ותשובות מעמוד העזרה**\n"
        "אלה התשובות שכתובות באתר. כששואלים על אחד הנושאים האלה, עני לפי "
        "התשובה שכתובה כאן ואל תוסיפי עליה. «שלכם» ו«החנות שלכם» פונות לבית "
        "עסק. בתשובה שמזכירה את «העמוד הזה» או קישור, כתבי במקום זה את "
        "הכתובת שבסוגריים, או תני רק את התשובה אם אין כתובת.\n" + "\n".join(lines)
    )
