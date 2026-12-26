"""MEH-4443: every outgoing subject is one line, whatever text the caller put in it.

Owner- and customer-typed text (business names, customer names, event titles)
is put into ~20 subjects; only some callers flattened it. `_deliver` now does it
for all of them.
"""

from __future__ import annotations

import pytest

from app.config import settings
from app.services import email as email_module


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(settings, "resend_api_key", "re_test")
    monkeypatch.setattr(email_module, "_route_outside_production", lambda *a: a)

    class _Emails:
        @staticmethod
        def send(params):
            calls.append(params)
            return {"id": "x"}

    class _Resend:
        Emails = _Emails

    monkeypatch.setattr(email_module, "configure_resend", lambda key: _Resend)
    return calls


@pytest.mark.parametrize(
    "typed",
    ["משק\nהגליל", "משק\r\nהגליל", "משק\tהגליל", "משק \n  הגליל"],
)
def test_a_typed_line_break_never_reaches_the_subject(sent, typed):
    email_module.send_email("a@farm.co.il", f"הזמנה מ{typed}", "b")
    assert sent[0]["subject"] == "הזמנה ממשק הגליל"


def test_a_plain_subject_is_unchanged(sent):
    email_module.send_email("a@farm.co.il", "מהמקור - דיווח חדש על משק", "b")
    assert sent[0]["subject"] == "מהמקור - דיווח חדש על משק"
