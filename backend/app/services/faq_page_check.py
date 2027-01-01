# guard-ok: backend/pyproject.toml is edit-denied for CC; Sapir adds this file to [tool.mypy].files (MEH-3506 PR)
"""
Module:   faq_page_check
Purpose:  Which of a business's own answers contradicts what its page says
          (MEH-3506): «אין משלוחים» in an answer while the page lists delivery
          areas. A customer meets both, and the site chat quotes both.
Touches:  The Anthropic API (one fast-tier call for all the answers together).
          Reads the business; writes nothing.
Does NOT: block or change a save, store a verdict, or show the model's words:
          the owner sees a fixed sentence and a link, chosen by `subject`.
Related:  routers/producer_faqs.py check_my_faqs (the one caller) ·
          services/chat_business_context.py facts (the same facts the chat
          answers from) · frontend .../edit/cards/FaqCard.jsx.
History:  MEH-3506 (creation).

Fail-open: no key, a spent ceiling, a failed or cut call → no conflicts.
"""

from __future__ import annotations

import json
import logging
from typing import Any

from app.services.kashrut_status import kashrut_status
from app.services.ai_client import log_stopped
from app.config import ai_fast_request_kwargs
from app.services import ai_budget
from app.services.menu_reader import _get_client, as_fast  # REUSES: one client
from app.services.moderation_prompt import wrap_submission

logger = logging.getLogger(__name__)

# What an answer can contradict. Each has one place in the dashboard where the
# owner fixes it (frontend/lib/faq-conflicts.js).
SUBJECTS = (
    "delivery",
    "pickup",
    "hours",
    "ordering",
    "payment",
    "prices",
    "ingredients",
    "kashrut",
)

# True for this minute only, or not the owner's word: nothing to contradict.
_NOT_COMPARED = (
    "about",
    "now_in_israel",
    "on_its_page",
    "open_now",
    "next_opening",
    "extra_services_open_now",
    "on_vacation_until",
    "taking_orders",
    "rating",
    "reviews",
    "questions_and_answers",
)

_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "compared": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "number": {"type": "integer"},
                    "subject": {"type": "string", "enum": list(SUBJECTS)},
                    "answer_says": {"type": "string"},
                    "page_says": {"type": "string"},
                    "both_can_be_true": {"type": "boolean"},
                },
                "required": [
                    "number",
                    "subject",
                    "answer_says",
                    "page_says",
                    "both_can_be_true",
                ],
                "additionalProperties": False,
            },
        }
    },
    "required": ["compared"],
    "additionalProperties": False,
}

_SYSTEM = (
    "לפניך עמוד של בית עסק לאוכל (page) ותשובות שבית העסק כתב לשאלות של "
    "לקוחות (answers). מצא תשובות שסותרות את העמוד, כך שלקוח שקורא את שניהם "
    "יקבל שני מידעים שלא יכולים להיות נכונים יחד.\n"
    "לכל תשובה שעוסקת במשהו שכתוב במפורש בעמוד, הוסף שורה ל-compared: מה "
    "התשובה אומרת, מה העמוד אומר, והאם שניהם יכולים להיות נכונים יחד.\n"
    "כללים:\n"
    "1. שדה ריק, null, false או חסר בעמוד פירושו «לא כתוב». זו לא סתירה: "
    "אל תוסיף שורה.\n"
    "2. תשובה שמוסיפה פרט, מסייגת או מפרטת מקרה מיוחד (אירוע, הזמנה גדולה, "
    "חג) יכולה להיות נכונה יחד עם העמוד: both_can_be_true=true.\n"
    "3. מחיר «מ-» או טווח בעמוד לא סותר מחיר אחר בתשובה שנמצא בטווח.\n"
    "4. opening_hours מלא הוא כל ימי הפתיחה: תשובה שאומרת שפתוח ביום שלא "
    "מופיע בו סותרת אותו. תשובה שאומרת «בתיאום» או «לפעמים» לא סותרת.\n"
    "5. בספק: both_can_be_true=true.\n"
    "אין תשובה שעוסקת במה שכתוב בעמוד? החזר compared ריק."
)


def page_facts(data: dict[str, Any], producer: Any) -> dict[str, Any]:
    """The facts of chat_business_context.facts, without what cannot be
    contradicted, and with the page's kashrut line."""
    page = {k: v for k, v in data.items() if k not in _NOT_COMPARED}
    # MEH-4821: the one rule, so an expired certificate is not «מאומתת».
    status = kashrut_status(
        getattr(producer, "kashrut_none_declared_at", None),
        getattr(producer, "kashrut_verified_at", None),
        getattr(producer, "kashrut_expires_at", None),
    )
    if status == "certified":
        page["kashrut"] = "תעודת כשרות מאומתת"
    elif status == "no_certificate":
        page["kashrut"] = "בלי תעודת כשרות"
    return page


def conflicts(faqs: list[Any], page: dict[str, Any]) -> list[dict[str, Any]]:
    """`[{"id", "subject"}]`, one per answer at most, in the answers' order."""
    client = as_fast(_get_client())
    if not faqs or client is None or not ai_budget.allow("fast"):
        return []
    rule, content = wrap_submission(
        "faq_check",
        {
            "page": page,
            "answers": [
                {"number": n, "question": f.question, "answer": f.answer}
                for n, f in enumerate(faqs, 1)
            ],
        },
    )
    try:
        response = client.messages.create(
            **ai_fast_request_kwargs(json_schema=_SCHEMA),
            max_tokens=2500,
            system=f"{_SYSTEM}\n{rule}",
            messages=[{"role": "user", "content": content}],
        )
        if response.stop_reason != "end_turn":
            log_stopped("faq-check", response.stop_reason)
            return []
        raw = next((b.text for b in response.content if b.type == "text"), "")
        compared = json.loads(raw)["compared"]
        found = {
            row["number"]: row["subject"]
            for row in reversed(compared)  # the first line of an answer wins
            if row["both_can_be_true"] is False and row["subject"] in SUBJECTS
        }
    except Exception as exc:  # noqa: BLE001 — fail-open boundary, logged
        logger.warning("[faq-check] failed: %s", type(exc).__name__)
        return []
    return [
        {"id": f.id, "subject": found[n]} for n, f in enumerate(faqs, 1) if n in found
    ]
