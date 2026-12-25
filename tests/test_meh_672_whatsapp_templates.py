"""MEH-672 chunk 1/5 — typed WhatsApp template foundation.

Unit tests for app/services/whatsapp_templates.py. Pure construction +
to_components() assertions; no DB, no network, no conftest fixtures.

Covers the failure class MEH-672 exists to close (MEH-509 param
mismatch): missing param, extra param, and that to_components() matches
the exact components array the current string+list send_template
produces — including the zero-param empty-components case.
"""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.services.whatsapp_templates import (
    AfterHoursResponseHeV2,
    ProducerApprovedV2,
    ProducerWelcomeV1,
    ProducerWelcomeV3,
    VacationResponseHeV3,
    WhatsAppTemplate,
)


# ---- ClassVar contract (names + language) ----------------------------------

def test_template_names_and_language_match_meta():
    assert ProducerWelcomeV1.name == "producer_welcome_v1"
    assert ProducerApprovedV2.name == "producer_approved_v2"
    assert AfterHoursResponseHeV2.name == "after_hours_response_he_v2"
    assert VacationResponseHeV3.name == "vacation_response_he_v3"
    # All four are Hebrew; language defaults on the base.
    for cls in (ProducerWelcomeV1, ProducerApprovedV2, AfterHoursResponseHeV2, VacationResponseHeV3):
        assert cls.language == "he"
        assert issubclass(cls, WhatsAppTemplate)


# ---- Missing required field → ValidationError ------------------------------

def test_missing_required_field_raises():
    with pytest.raises(ValidationError):
        ProducerWelcomeV1()  # type: ignore[call-arg] — missing producer_name
    with pytest.raises(ValidationError):
        ProducerApprovedV2()  # type: ignore[call-arg]
    with pytest.raises(ValidationError):
        VacationResponseHeV3()  # type: ignore[call-arg] — missing recipient


# ---- Extra field → ValidationError (extra="forbid") ------------------------

def test_extra_field_raises():
    with pytest.raises(ValidationError):
        ProducerWelcomeV1(producer_name="ספיר", extra="nope")  # type: ignore[call-arg]
    with pytest.raises(ValidationError):
        AfterHoursResponseHeV2(unexpected="x")  # type: ignore[call-arg]


# ---- to_components() shape (matches whatsapp.py:88-97 output) ---------------

def test_producer_welcome_components():
    comps = ProducerWelcomeV1(producer_name="ספיר").to_components()
    assert comps == [
        {"type": "body", "parameters": [{"type": "text", "text": "ספיר"}]}
    ]


def test_producer_welcome_v3_components():
    # MEH-2320: same one-param body shape as v1, under the new name.
    assert ProducerWelcomeV3.name == "producer_welcome_v3"
    assert ProducerWelcomeV3.language == "he"
    comps = ProducerWelcomeV3(producer_name="מאפיית הכרם").to_components()
    assert comps == [
        {"type": "body", "parameters": [{"type": "text", "text": "מאפיית הכרם"}]}
    ]


def test_producer_approved_components():
    comps = ProducerApprovedV2(producer_name="חוות הדס").to_components()
    assert comps == [
        {"type": "body", "parameters": [{"type": "text", "text": "חוות הדס"}]}
    ]


def test_vacation_components_single_recipient_param():
    comps = VacationResponseHeV3(recipient="מהמקור").to_components()
    assert comps == [
        {"type": "body", "parameters": [{"type": "text", "text": "מהמקור"}]}
    ]


def test_after_hours_emits_no_components_block():
    # Zero fields ⇒ [] (no components block), matching the current
    # empty-params path in send_template (whatsapp.py:88-97).
    assert AfterHoursResponseHeV2().to_components() == []
