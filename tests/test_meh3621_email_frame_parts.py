"""MEH-3621 — the frame() parts the hand-built templates needed when they moved
onto email_layout.frame(): an empty body cell, a footer line, a note row.
"""

from __future__ import annotations

import re
from pathlib import Path

from app.services.email_layout import button, frame, note_row


def test_empty_rows_leave_no_empty_body_cell() -> None:
    with_rows = frame("כותרת", "גוף", button("https://x.example", "לחצו"))
    without = frame("כותרת", "", "<tr><td>קוד</td></tr>")
    assert "padding:18px 22px 6px" in with_rows
    assert "padding:18px 22px 6px" not in without
    assert "<tr><td>קוד</td></tr>" in without


def test_text_with_no_button_under_it_keeps_its_distance_from_the_edge() -> None:
    assert "padding:18px 22px 22px" in frame("כותרת", "גוף")


def test_footer_html_sits_above_the_signature() -> None:
    html = frame("כותרת", "גוף", footer_html='<a href="https://x.example/u">להפסקה</a>')
    # MEH-3594: the signature is email_signoff_html() (flower mark + name).
    assert html.index("להפסקה") < html.index("צוות מהמקור</span></td>")
    assert "להפסקה" not in frame("כותרת", "גוף")


def test_note_row_is_muted_and_empty_input_adds_nothing() -> None:
    assert note_row("   ") == ""
    row = note_row("הקישור תקף ל-24 שעות.")
    assert row.startswith("<tr><td") and "הקישור תקף ל-24 שעות." in row
    assert "font-size:13px" in row


def test_the_body_declares_rtl() -> None:
    """Gmail and Outlook inherit direction from <body>; MEH-2151 checks it on
    the approval email, and every email shares this body now."""
    html = frame("כותרת", "גוף", button("https://x.example", "לחצו"))
    body_tag = html[html.index("<body") : html.index(">", html.index("<body"))]
    assert "direction:rtl" in body_tag


def test_frame_asks_mail_apps_to_keep_it_light():
    """MEH-3916: Apple Mail (and some Outlook versions) honour color-scheme and
    leave a «light only» email in its own colours instead of darkening it. Gmail
    ignores the tag and recolours anyway; the transparent logo covers that case."""
    html = frame("x", "y")
    head = html[: html.index("</head>")]
    assert '<meta name="color-scheme" content="light only">' in head
    assert '<meta name="supported-color-schemes" content="light only">' in head


def test_a_price_never_breaks_before_its_sign() -> None:
    html = frame("לתשלום 180 ₪", '<p title="45 ₪">סך הכול 1,200.50 ₪</p>')
    assert "180\u00a0₪" in html and "1,200.50\u00a0₪" in html
    assert 'title="45 ₪"' in html  # an attribute is left alone


def test_stop_links_after_the_sign_off_go_to_the_small_print():
    """A reminder's «stop these» lines were buttons under a stray «צוות מהמקור»
    in the middle of the letter (Fable's check, 24/12/2026)."""
    from app.services.email_layout import text_to_html

    html = text_to_html(
        "נושא",
        "שלום,\n\nלעדכון:\nhttps://x.example/edit\n\nצוות מהמקור\n\n"
        "לא לשלוח לי תזכורות לפני חג: https://x.example/stop\n\n"
        "להפסקת התזכורות לעדכון פרטי העסק: https://x.example/unsub\n",
    )
    assert html.count("border-radius:10px") == 1  # the one real button
    assert html.count("צוות מהמקור") == 1
    assert html.index("</table>\n      </td></tr>") < html.index("x.example/stop")
    assert html.index("x.example/stop") < html.index("x.example/unsub")


def test_a_stop_line_inside_the_letter_stays_where_it_is():
    from app.services.email_layout import text_to_html

    html = text_to_html(
        "נושא", "שלום,\n\nביטול ההזמנה: https://x.example/c\n\nצוות מהמקור"
    )
    assert html.count("border-radius:10px") == 1


def test_every_stop_line_we_send_goes_to_the_small_print():
    """The onboarding line is longer than a button label and was missed."""
    from app.services.email_layout import text_to_html
    from app.services.owner_email_prefs import STOP_LINE

    for line in STOP_LINE.values():
        html = text_to_html(
            "נושא", f"שלום,\n\nצוות מהמקור\n\n{line}: https://x.example/stop\n"
        )
        assert html.count("צוות מהמקור") == 1, line
        assert f">{line}</a>" in html, line
        assert "border-radius:10px" not in html, line


def test_a_divider_of_the_plain_text_is_not_drawn():
    from app.services.email_layout import text_to_html

    html = text_to_html("כותרת", "שלום,\n\n---\n\nטקסט\n\nצוות מהמקור\n")
    assert "---" not in html
    assert "טקסט" in html


def test_the_open_question_stands_under_the_answers():
    from app.services import page_freshness as pf

    _, body = pf.build_email(
        "א", "https://c.example", "https://d.example", question="איך משלמים?"
    )
    assert body.index("https://d.example") < body.index("איך משלמים?")
    assert body.index("איך משלמים?") < body.index("צוות מהמקור")


def test_a_screen_reader_gets_a_name_a_heading_and_a_language() -> None:
    """MEH-4069: some mail apps drop <html> and <body> with their dir and lang,
    so the first element inside carries them again."""
    html = frame('ההזמנה ב<bdi dir="ltr">12:00</bdi>', "גוף")
    assert "<title>ההזמנה ב12:00</title>" in html
    assert html.count("<h1 ") == 1 and "margin:0" in html[html.index("<h1 ") :]
    after_body = html[html.index(">", html.index("<body")) + 1 :].lstrip()
    assert after_body.startswith('<div dir="rtl" lang="he">')
    english = frame("Your order", "Text", lang="en")
    assert '<div dir="ltr" lang="en">' in english and 'dir="rtl"' not in english


def test_running_text_is_16px_in_every_email() -> None:
    """MEH-4069 (Sapir 30/12/2026): 16 is the size phones read without zoom.
    Small print (11 to 14) and headings keep theirs."""
    app = Path(__file__).resolve().parents[1] / "backend/app"
    fifteen = re.compile(r"font-size:15px|size: int = 15\b")  # typed, or a default
    small = [p.name for p in app.rglob("*.py") if fifteen.search(p.read_text("utf-8"))]
    assert small == []
