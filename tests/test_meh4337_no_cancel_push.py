"""
Module:   test_meh4337_no_cancel_push
Purpose:  The emails a customer gets about a sign-up or a surprise bag do not
          invite a cancel («לא מסתדר? / לא תוכלו להגיע? / אם … לא מתאים,
          אפשר לבטל כאן»). The cancel link stays, as a quiet line, never a
          button.
Related:  backend/app/services/registration_emails.py (_quiet_link),
          backend/app/services/rescue_emails.py (render_reservation_email)
History:  MEH-4337 (creation; Sapir 05/12 «למה שתתבע את זה בהודעה»)
"""

import re

import pytest

from app.services import registration_emails as re_mod
from app.services.registration_emails import RegistrantEmail

URL = "https://mehamakor.co.il/registration/t"
PUSH = re.compile(r"לא מסתדר|לא תוכלו להגיע|לא מתאים|כדאי לבטל|אפשר לבטל כאן")
BUTTON = "border:2px solid #2e6853"


def _m():
    return RegistrantEmail(
        title="יום פתוח",
        date_text="17.11.2026",
        time_text="10:00",
        place="חדרה",
        host_name="מאפיית הגליל",
        cancel_url=URL,
    )


@pytest.mark.parametrize(
    ("send", "extra"),
    [
        (re_mod.send_registrant_moved, {}),
        (re_mod.send_registrant_course_changed, {"meetings": ("17.11.2026, 10:00",)}),
        (re_mod.send_registration_reminder, {}),
        (re_mod.send_registrant_method_changed, {}),
    ],
)
def test_a_sign_up_email_keeps_the_link_without_inviting_a_cancel(
    monkeypatch, send, extra
):
    out = []
    monkeypatch.setattr(re_mod, "send_email", lambda *a, **k: out.append((a, k)))
    send("a@example.com", _m(), **extra)
    ((args, kwargs),) = out
    body, html = args[2], kwargs.get("html", "")
    assert f"ביטול ההרשמה: {URL}" in body
    assert PUSH.search(body) is None
    assert PUSH.search(html) is None
    assert BUTTON not in html  # a quiet link, not a button
