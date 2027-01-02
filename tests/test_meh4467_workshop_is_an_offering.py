"""MEH-4467: texts about the first offering count a workshop, as the gate does.

`submission_gate._has_offering` takes a product or a workshop. The AI-gaps card
asked a workshop host «אילו מוצרים יש לכם?», and the owners' assistant and the
admin's chat card named only a product.
"""

import json
from pathlib import Path

import pytest

from app.routers.chat import _base_system_prompt
from app.services import (
    admin_producer_emails,
    experience_notifications,
    onboarding_followup,
    owner_assistant,
    pending_nudge,
)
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
    listed = "(תמונה, מוצר או סדנה, "
    assert listed in answer
    assert listed in _base_system_prompt()


@pytest.mark.parametrize("body", ["_EMAIL_2_BODY", "_EMAIL_3_BODY", "_EMAIL_4_BODY"])
def test_the_emails_after_joining_speak_to_a_workshop_host_too(body):
    assert "סדנ" in getattr(onboarding_followup, body)


def test_the_photo_email_subject_is_not_only_about_products():
    assert "מוצר" not in onboarding_followup._EMAIL_3_SUBJECT


@pytest.mark.parametrize(
    "render", ["_producer_approved_body", "_producer_approved_html"]
)
def test_the_approval_email_names_the_page_not_its_products(render):
    email = getattr(admin_producer_emails, render)("הסטודיו של נעמה", "naama-studio")
    assert "לעדכון החנות שלכם" in email
    assert "מוצרים" not in email


def test_the_review_emails_fit_a_workshop(monkeypatch):
    sent = []
    monkeypatch.setattr(
        experience_notifications,
        "_send_email",
        lambda _to, subject, body, **_kw: sent.append(subject + body),
    )
    experience_notifications.notify_host_approved("a@example.com", "סדנת לחם", "1")
    experience_notifications.notify_host_changes_requested(
        "a@example.com", "סדנת לחם", "1", "חסרה תמונה"
    )
    experience_notifications.notify_host_rejected("a@example.com", "סדנת לחם", "")
    assert len(sent) == 3
    assert "/experiences/1" in sent[0]
    experience_notifications.notify_host_approved(
        "a@example.com", "סדנת לחם", "1", on_site=False
    )
    assert "/experiences/1" not in sent[3]
    assert "כשבית העסק שלכם יאושר" in sent[3]
    for text in sent:
        assert '"סדנת לחם"' in text
        assert "החוויה" not in text


def test_the_form_and_the_guide_never_say_experience_alone():
    messages = json.loads(HE.read_text(encoding="utf-8"))

    def strings(node):
        if isinstance(node, dict):
            return [s for child in node.values() for s in strings(child)]
        return [node]

    texts = (
        strings(messages["experiences"]["new"])
        + strings(messages["guides"]["events_workshops"])
        + strings(messages["dashboard"]["producer"]["manage_experiences"])
    )
    named = [t for t in texts if "חווי" in t]
    assert named, "control: some lines do name it"
    assert [t for t in named if "סדנ" not in t] == []
