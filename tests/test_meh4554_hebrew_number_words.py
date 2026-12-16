"""MEH-4554: numbers an owner writes as words back the AI draft like digits.

Real data: the event and delivery lines are verbatim from live pages and
collected sources (משק פורר, פרדס בית הראשונים, מגולגלות, ארצנו, 10/12);
«שעה וחצי» / «לעוגה אחת» are Sapir's own words in the calculator test (10/12).
The word phrasings are the sweep's (form_filler drops 26 of them on staging
before this change); none was edited to pass.
"""

from __future__ import annotations

import pytest

from app.services import form_filler as ff
from app.services import page_filler as pf
from app.services.hebrew_numbers import digitize, hours_in


def _int(form: str, key: str, value: int, text: str) -> int | None:
    field = next(f for f in ff.load_map(form)["fields"] if f["key"] == key)
    return ff._int(value, field, text)


BACKED = [
    # digits, as on live pages: these passed before and must still pass
    ("event", "price", "קטיף עצמי: 50 ₪ למשתתף, החל מגיל שנה.", 50),
    (
        "event",
        "price",
        "קטיף עצמי של פירות הדר בפרדס, כל שבת בין 10:00 ל-15:00 עד מרץ. 40 ₪ לאדם.",
        40,
    ),
    (
        "delivery",
        "delivery_fee",
        "קופסה 13 יח׳ 65 ₪, 10 טעמים. משלוח 20 ₪, חינם מעל 65 ₪.",
        20,
    ),
    (
        "delivery",
        "free_delivery_above",
        "קופסה 13 יח׳ 65 ₪, 10 טעמים. משלוח 20 ₪, חינם מעל 65 ₪.",
        65,
    ),
    (
        "delivery",
        "delivery_fee",
        "דמי משלוח 30 ₪, מינימום 200–600 לפי אזור, פעם בשבוע.",
        30,
    ),
    # words
    ("event", "max_participants", "עד עשרים משתתפים", 20),
    ("experience", "duration_minutes", "הסדנה נמשכת שלוש שעות", 180),
    ("experience", "duration_minutes", "סיור של שעה ורבע", 75),
    ("experience", "duration_minutes", "שעתיים וחצי של בישול", 150),
    ("experience", "max_participants", "קבוצה של עד שמונה משתתפים", 8),
    ("experience", "price_per_person", "מאה וחמישים ש״ח למשתתף", 150),
    ("recipe", "servings", "מתכון לשש מנות", 6),
    ("recipe", "servings", "יוצא תריסר עוגיות", 12),
    ("recipe", "servings", "לשש עשרה פרוסות", 16),
    ("recipe", "servings", "מספיק לשמונה סועדים", 8),
    ("recipe", "prep_time_min", "הכנה: רבע שעה", 15),
    ("recipe", "prep_time_min", "עשרים דקות הכנה", 20),
    ("recipe", "prep_time_min", "הכנה שעה וחצי כולל התפחה", 90),
    ("recipe", "cook_time_min", "בישול של שלוש שעות על אש קטנה", 180),
    ("order_setup", "lead_time_hours", "מזמינים שלושה ימים מראש", 72),
    ("order_setup", "lead_time_hours", "לפחות שבוע מראש", 168),
    ("order_setup", "cancel_cutoff_hours", "ביטול עד יום לפני", 24),
    ("order_setup", "cancel_cutoff_hours", "אפשר לבטל עד ארבעים ושמונה שעות לפני", 48),
    ("order_setup", "slot_cap", "עד חמש הזמנות בכל חלון", 5),
    ("order_setup", "min_order", "הזמנה מינימלית מאה שקל", 100),
    ("delivery", "delivery_fee", "דמי משלוח עשרים שקלים", 20),
    ("delivery", "free_delivery_above", "משלוח חינם בהזמנה מעל מאתיים שקל", 200),
    ("group_buy", "min_participants", "צריך לפחות עשר משפחות", 10),
    ("group_buy", "price_per_unit_regular", "מחיר רגיל: חמישים שקל", 50),
]


@pytest.mark.parametrize(("form", "key", "text", "value"), BACKED)
def test_a_number_the_text_states_is_kept(
    form: str, key: str, text: str, value: int
) -> None:
    assert _int(form, key, value, text) == value


NOT_BACKED = [
    ("recipe", "servings", "מגישים ביום שני, 4 מנות", 2),  # Monday
    ("recipe", "servings", "שתי ביצים, 6 מנות", 2),  # eggs, not servings
    ("event", "price", "אחת לחודש, 40 ₪ לאדם", 1),  # «once a month»
    ("order_setup", "lead_time_hours", "אופים פעם בשבוע, מזמינים יום מראש", 168),
    ("experience", "duration_minutes", "60 ₪ לשעה", 60),  # a rate (leaked before)
    (
        "experience",
        "duration_minutes",
        "מתחילים בשעה 3",
        180,
    ),  # a clock time (leaked before)
    ("experience", "duration_minutes", "מתחילים בשעה שלוש", 180),
    ("event", "max_participants", "סעודת שבע ברכות ל-80 איש", 7),
    ("group_buy", "min_participants", "אחד המשתתפים מביא 5 משפחות", 1),
    # the fresh reviewer's cases (10/12)
    ("recipe", "servings", "שש ושבע מנות", 13),  # «6 or 7», not a sum
    ("recipe", "servings", "שנים עשר מנות", 10),
    ("experience", "duration_minutes", "ביום שני שעות הפתיחה", 120),
]


@pytest.mark.parametrize(("form", "key", "text", "value"), NOT_BACKED)
def test_a_number_the_text_does_not_state_for_the_field_is_dropped(
    form: str, key: str, text: str, value: int
) -> None:
    assert _int(form, key, value, text) is None


@pytest.mark.parametrize(
    ("text", "hhmm"),
    [
        ("הסדנה מתחילה ב-8 בערב", "20:00"),
        ("הסדנה מתחילה בשמונה בערב", "20:00"),
        ("מתחילים בעשר בבוקר", "10:00"),
        ("בשש וחצי בערב", "18:30"),
        ("בארבע אחר הצהריים", "16:00"),
        ("כל יום חמישי בין 16:30 ל-18:30", "16:30"),
    ],
)
def test_a_start_time_in_words_or_on_the_12_hour_clock_is_kept(
    text: str, hhmm: str
) -> None:
    assert ff._time(hhmm, text) == hhmm


def test_an_evening_hour_needs_the_evening_word() -> None:
    assert ff._time("20:00", "מתחילים ב-8") is None


@pytest.mark.parametrize(
    ("text", "hhmm"),
    [
        ("1 בלילה", "13:00"),
        ("2 בלילה", "14:00"),
        ("10 בצהריים", "22:00"),
        ("3 וחצי מנות", "03:30"),
    ],
)
def test_a_period_word_backs_only_its_own_hours(text: str, hhmm: str) -> None:
    assert ff._time(hhmm, text) is None


def test_two_in_the_afternoon_is_fourteen() -> None:
    assert ff._time("14:00", "פתוחים עד 2 בצהריים") == "14:00"


@pytest.mark.parametrize(
    ("text", "hours"),
    [
        ("פתוח ראשון עד חמישי משמונה בבוקר עד ארבע אחה״צ", "Sun-Thu 08:00-16:00"),
        ("שישי משמונה וחצי עד שתיים", "Fri 08:30-14:00"),
    ],
)
def test_page_hours_written_in_words_are_kept(text: str, hours: str) -> None:
    assert pf._hours(hours, text) == hours


@pytest.mark.parametrize(
    ("text", "out"),
    [
        ("לשש מנות", "ל6 מנות"),
        ("מאה וחמישים ש״ח", "150 ש״ח"),
        ("שלוש מאות ועשרים", "320"),
        ("חמישה אלף", "5000"),
        ("אלף ומאתיים", "1200"),
        ("עשרים ואחת", "21"),
        ("שתים עשרה", "12"),
        ("שבוע מראש", "7 ימים מראש"),
        ("ביום שני", "ביום שני"),  # ambiguous words stay in strict mode
        ("שנים עשר", "12"),
        ("חמש ושש", "5 ו6"),  # two numbers, never their sum
        ("שלושים ושש", "36"),
    ],
)
def test_digitize(text: str, out: str) -> None:
    assert digitize(text, strict=True) == out


def test_hours_in_reads_working_time() -> None:
    assert hours_in("שעה וחצי") == {1.5}
    assert hours_in("שעתיים ורבע") == {2.25}
    assert hours_in("חצי שעה") == {0.5}
    assert hours_in("60 ₪ לשעה") == set()
    assert hours_in("בשעה 9") == set()
