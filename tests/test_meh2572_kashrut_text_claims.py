"""MEH-2572: the morning digest names, once, a business whose own text says it
is kosher while no current certificate stands behind it. Driven through the
real digest with only Resend replaced."""

from __future__ import annotations

from datetime import datetime, timedelta
from unittest.mock import patch

import pytest

from app.config import settings
from app.services import admin_digest
from app.services.kashrut_text_claims import claimed_kashrut
from conftest import make_producer

SITE = "https://mehamakor.co.il"
NOW = datetime(2026, 12, 23, 6, 0)  # 08:00 Israel
CHECKED = datetime(2026, 1, 1, 10, 0)


@pytest.fixture(autouse=True)
def _admin(monkeypatch):
    monkeypatch.setattr(settings, "admin_email", "admin@mehamakor.co.il")
    monkeypatch.setattr(settings, "frontend_url", SITE)


@pytest.fixture
def mail():
    with patch("app.services.email.send_email_result", return_value="sent") as send:
        yield send


def _says_kosher(db, text="לחם מחמצת. המאפייה כשרה מהדרין.", **fields):
    p = make_producer(db, name="מאפיית שקד")
    p.description = text
    for field, value in fields.items():
        setattr(p, field, value)
    db.commit()
    return p


def _send(db, days=0) -> int:
    return admin_digest.send_morning_digest(db, now=NOW + timedelta(days=days))


@pytest.mark.parametrize(
    ("text", "quote"),
    [
        # Live pages on 23/12/2026.
        (
            "קמחים ומארזים.\nבחצר המשק פועל בית הקפה \"שישו\", כשר למהדרין.",
            "בחצר המשק פועל בית הקפה \"שישו\", כשר למהדרין",
        ),
        ("יש גם זוגות ושלישיות.\n\nכשר.", "כשר"),
        ("עד שבוע.\n\nכשרות: רבנות ירושלים.\nמשלוחים", "כשרות: רבנות ירושלים"),
        (
            "כשרות: המאפייה כשרה מהדרין.  בנקודת המכירה בעמיעד אין עוד השגחה, אבל",
            "כשרות: המאפייה כשרה מהדרין",
        ),
        ("קיימת תעודת כשרות מהדרין. עוגות", "קיימת תעודת כשרות מהדרין"),
        ("הבשר לא כשר: השחיטה כשרה, אבל הבשר לא עובר הכשרה", None),
        ("דבש, יין בוטיק (בלי תעודת כשרות), זעתר", None),
        # Words that only look alike.
        ("אופה מוכשרת עם כשרון, אחרי הכשרה מקצועית", None),
        ("בהשגחת הבד״ץ", "בהשגחת הבד״ץ"),
        ("All our bread is kosher", "All our bread is kosher"),
        ("This place is not kosher", None),
        # A word between, and a denial of something else.
        ("לחם ללא גלוטן וכשר", "לחם ללא גלוטן וכשר"),
        ("לא כשר לפסח, כשר כל השנה", "לא כשר לפסח, כשר כל השנה"),
        ("לא רק כשר, גם טעים", "לא רק כשר, גם טעים"),
        ("הבשר לא כשר. הגבינה כשרה", "הגבינה כשרה"),
        ("העוגות כשרות, הלחמניות לא כשרות", "העוגות כשרות, הלחמניות לא כשרות"),
        ("אין לנו תעודת כשרות", None),
        ("אין לנו כשרות מהדרין של הרבנות", None),
        ("הילדים אופים בהשגחה הורית", None),
        ("העסק אינו מחזיק תעודת כשרות", None),
        ("ללא השגחת הרבנות", None),
        ("כשרות: אין", None),
        ("טרם קיבלנו תעודת כשרות", None),
        ("בהכשר הרב לנדא", "בהכשר הרב לנדא"),
        ("בהשגחה מלאה", "בהשגחה מלאה"),
        ("מוצרי הבד”ץ", "מוצרי הבד”ץ"),
        ("הגידול בהשגחת אגרונום, בהשגחה וטרינרית", None),
        ("אנחנו ברחוב הרבנות 5", None),
        (None, None),
        ("", None),
    ],
)
def test_what_counts_as_saying_kosher(text, quote):
    assert claimed_kashrut([text]) == quote


def test_one_line_under_worth_checking_and_only_once(db, mail):
    p = _says_kosher(db)
    assert _send(db) == 1
    assert (
        "כדאי לבדוק\n"
        "- מאפיית שקד: בטקסט של בית העסק כתוב \"המאפייה כשרה מהדרין\", ואין אצלנו "
        "תעודת כשרות בתוקף, אז המשפט לא מוצג באתר. "
        f"לעדכון: {SITE}/admin/producers/{p.id}/edit\n"
    ) in mail.call_args.args[2]
    assert _send(db, days=1) == 0


def test_the_short_description_is_read_too(db, mail):
    _says_kosher(db, "לחם מחמצת.", short_description="מאפייה כשרה")
    assert _send(db) == 1


@pytest.mark.parametrize("expires", [None, NOW + timedelta(days=5)])
def test_a_current_certificate_is_silent(db, mail, expires):
    _says_kosher(db, kashrut_verified_at=CHECKED, kashrut_expires_at=expires)
    assert _send(db) == 0


def test_the_text_is_named_when_the_certificate_lapses(db, mail):
    _says_kosher(
        db, kashrut_verified_at=CHECKED, kashrut_expires_at=NOW + timedelta(hours=1)
    )
    assert _send(db) == 0
    assert _send(db, days=1) == 2  # the certificate, and the text left behind
    assert _send(db, days=2) == 0


def test_a_hidden_business_is_silent(db, mail):
    _says_kosher(db, status="pending")
    assert _send(db) == 0


def test_the_owners_own_story_is_read_too(db, mail):
    _says_kosher(db, "לחם מחמצת.", owner_bio="המאפייה שלנו כשרה.")
    assert _send(db) == 1


def test_new_words_are_named_again(db, mail):
    p = _says_kosher(db)
    assert _send(db) == 1
    p.description = "הכול כשר."
    db.commit()
    assert _send(db, days=1) == 1
    p.description = "הכול כשר. ועכשיו גם עוגות."  # the claim itself did not change
    db.commit()
    assert _send(db, days=2) == 0


def test_an_email_that_was_not_sent_reports_again(db):
    _says_kosher(db)
    with patch("app.services.email.send_email_result", return_value="failed"):
        _send(db)
    with patch("app.services.email.send_email_result", return_value="sent"):
        assert _send(db, days=1) == 1


def test_a_long_sentence_and_a_line_break_in_the_name_stay_one_line(db, mail):
    p = _says_kosher(db, "אנחנו משק משפחתי " * 9 + "והכול כשר " + "ומתוק " * 9)
    p.name = "שקד\nשורה"
    db.commit()
    assert _send(db) == 1
    line = next(x for x in mail.call_args.args[2].splitlines() if "כשר" in x)
    assert "שקד שורה" in line and '…"' in line and '"…' in line and len(line) < 260
