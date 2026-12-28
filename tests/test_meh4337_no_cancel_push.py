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
PUSH = re.compile(r"לא מסתדר|לא תוכלו להגיע|לא מתאים|כדאי לבטל|אפשר לבטל כאן|אפשר לצאת")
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


def test_the_waitlist_offer_keeps_the_way_off_without_inviting_it(monkeypatch):
    out = []
    monkeypatch.setattr(re_mod, "send_email", lambda *a, **k: out.append((a, k)))
    re_mod.send_waitlist_offer("a@example.com", _m(), "https://mehamakor.co.il/x")
    ((args, kwargs),) = out
    body, html = args[2], kwargs.get("html", "")
    assert f"יציאה מרשימת ההמתנה: {URL}" in body
    assert PUSH.search(body) is None and PUSH.search(html) is None
    assert html.count(BUTTON) == 1  # «להרשמה» only; the way off is a quiet link


def test_a_long_pickup_place_is_capped_once(db):
    """The address is capped with its «איסוף מהכתובת» prefix, not before it."""
    from app.services import product_order_outbox as outbox
    from app.models.product_orders import ProductOrder

    place = "א" * 195
    text = outbox._fulfilment_text(ProductOrder(fulfilment="pickup"), place)  # noqa: SLF001
    assert text.startswith("איסוף מהכתובת א")
    assert len(text) == 200


def test_the_sign_up_confirmation_has_no_cancel_button():
    from app.services.registration_emails import VisitorEmail

    mail = re_mod.compose_visitor_confirmation(
        VisitorEmail(
            title="יום פתוח",
            date_text="17.11.2026",
            time_text="10:00",
            place="חדרה",
            host_name="מאפיית הגליל",
            item_url="https://mehamakor.co.il/x",
            cancel_url=URL,
        )
    )
    assert f"ביטול ההרשמה: {URL}" in mail.body
    # MEH-4467: one button, to the item's page; the cancel link is a plain line.
    assert mail.html.count(BUTTON) == 1
    assert f'<a href="{URL}" style="color:' in mail.html
