"""MEH-4467: texts about the first offering count a workshop, as the gate does.

`submission_gate._has_offering` takes a product or a workshop. The AI-gaps card
asked a workshop host «אילו מוצרים יש לכם?», and the owners' assistant and the
admin's chat card named only a product.
"""

import json
from pathlib import Path

import pytest

from app.routers.chat import SYSTEM_PROMPT
from app.services import owner_assistant, pending_nudge
from app.services.agent_gaps import agent_gaps
from app.services.mcp_apps_admin import LABELS
from app.services.submission_gate import MISSING_PRODUCT
from tests.conftest import make_submit_ready_producer
from tests.test_meh4423_workshop_host_gate import _no_products, _workshop

HE = Path(__file__).resolve().parents[1] / "frontend" / "messages" / "he.json"


@pytest.mark.parametrize(
    ("has_product", "has_workshop", "asked"),
    [
        (False, False, True),
        (False, True, False),
        (True, False, False),
        (True, True, False),
    ],
)
def test_products_gap(db, has_product, has_workshop, asked):
    producer, user = make_submit_ready_producer(db)
    if not has_product:
        _no_products(db, producer)
    if has_workshop:
        _workshop(db, user, status="approved")
    assert ("products" in agent_gaps(db, producer.id)) is asked


def test_a_rejected_workshop_leaves_the_gap(db):
    producer, user = make_submit_ready_producer(db)
    _no_products(db, producer)
    _workshop(db, user, status="rejected")
    assert "products" in agent_gaps(db, producer.id)


def test_the_assistant_and_the_admin_card_name_both():
    told, _where = owner_assistant._MISSING[MISSING_PRODUCT]
    for text in (told, LABELS["missing_product"]):
        assert "מוצר" in text
        assert "סדנה" in text


def test_the_admin_card_says_what_the_owner_reads():
    messages = json.loads(HE.read_text(encoding="utf-8"))
    missing = messages["dashboard"]["producer"]["draft"]["missing"]
    assert LABELS["missing_product"] == missing["product"]


def test_the_reminder_email_names_both():
    line = pending_nudge._MISSING_ITEM_PRODUCT
    assert "מוצר ראשון או סדנה" in line
    assert "בלי מוצר אחד או סדנה אחת" in line


def test_the_chat_says_the_same_on_the_button_and_in_the_prompt():
    answer = json.loads(HE.read_text(encoding="utf-8"))["chat"]["answers"]["register"]
    listed = "(תמונה, וגם מוצר ראשון או סדנה)"
    assert listed in answer
    assert listed in SYSTEM_PROMPT
