"""MEH-3652: no long dash in text a model writes for a reader, and an email
subject loses its brand prefix inside the email, whichever mark joins it."""

import pytest

from app.services import ai_text, email_layout, moderation_common, owner_assistant_tools


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("לחם מחמצת — אפוי כל בוקר", "לחם מחמצת, אפוי כל בוקר"),
        ("גבינות—מהגליל", "גבינות, מהגליל"),
        ("פתוח היום. — מחר סגור", "פתוח היום. מחר סגור"),
        ("אחת – שתיים", "אחת, שתיים"),
        ("פתוח 10:00–14:00", "פתוח 10:00–14:00"),
        ("פתוח 10:00 – 14:00", "פתוח 10:00–14:00"),
        ("9:00 — 14:00", "9:00–14:00"),
        ("מחיר: ₪20 – ₪30", "מחיר: ₪20–₪30"),
        ("20₪ — 30₪", "20₪–30₪"),
        ("נשארו 2. — 3 בדרך", "נשארו 2. 3 בדרך"),
        ("ראשון — חמישי, 9:00", "ראשון–חמישי, 9:00"),
        ("יום שני — יום רביעי", "יום שני–יום רביעי"),
        ("פתוח בשישי — שבת סגור", "פתוח בשישי, שבת סגור"),
        ("— פריט ברשימה", "— פריט ברשימה"),
        ("שורה ראשונה\nשורה שנייה", "שורה ראשונה\nשורה שנייה"),
        ("בלי קו", "בלי קו"),
    ],
)
def test_strip_long_dash(raw, clean):
    assert ai_text.strip_long_dash(raw) == clean


@pytest.mark.parametrize("mark", [": ", " — ", " - "])
def test_brand_prefix_is_dropped_from_the_heading(mark):
    assert (
        email_layout._BRAND_PREFIX.sub("", f"מהמקור{mark}הסרטון אושר") == "הסרטון אושר"
    )


def test_moderation_words_an_owner_reads_are_cleaned():
    out = moderation_common.verdict_from_text(
        '{"status": "FLAGGED", "reason": "חסר מחיר — הוסיפו", "suggestion": null}',
        "[t]",
    )
    assert out == {
        "status": "FLAGGED",
        "reason": "חסר מחיר, הוסיפו",
        "suggestion": None,
    }


def test_the_assistant_cleans_page_text_and_leaves_names_alone():
    clean = owner_assistant_tools._clean_prose
    assert clean("description", "לחם — כל בוקר") == "לחם, כל בוקר"
    for key in ("question", "answer", "text"):
        assert clean(key, "לחם — כל בוקר") == "לחם, כל בוקר"
    assert clean("name", "לחם — שיפון") == "לחם — שיפון"


def test_a_model_answer_has_plain_quotes():
    # MEH-4467: «» read as written by AI, in an answer as in the site's text.
    assert ai_text.clean_for_reader("לוחצים \u00abשמירה\u00bb.") == 'לוחצים "שמירה".'
