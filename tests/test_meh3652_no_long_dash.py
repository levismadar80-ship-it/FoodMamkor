"""MEH-3652: no long dash in text a model writes for a reader, and an email
subject loses its brand prefix inside the email, whichever mark joins it."""

import pytest

from app.services import ai_text, email_layout


@pytest.mark.parametrize(
    ("raw", "clean"),
    [
        ("לחם מחמצת — אפוי כל בוקר", "לחם מחמצת, אפוי כל בוקר"),
        ("גבינות—מהגליל", "גבינות, מהגליל"),
        ("פתוח היום. — מחר סגור", "פתוח היום. מחר סגור"),
        ("אחת – שתיים", "אחת, שתיים"),
        ("פתוח 10:00–14:00", "פתוח 10:00–14:00"),
        ("— פריט ברשימה", "— פריט ברשימה"),
        ("שורה ראשונה\nשורה שנייה", "שורה ראשונה\nשורה שנייה"),
        ("בלי קו", "בלי קו"),
    ],
)
def test_strip_long_dash(raw, clean):
    assert ai_text.strip_long_dash(raw) == clean


@pytest.mark.parametrize("mark", [": ", " — ", " - "])
def test_brand_prefix_is_dropped_from_the_heading(mark):
    assert email_layout._BRAND_PREFIX.sub("", f"מהמקור{mark}הסרטון אושר") == "הסרטון אושר"
