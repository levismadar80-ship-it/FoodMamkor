"""MEH-3296: a WhatsApp template body is checked against Meta's automatic
rejection rules before it is submitted.

The control is real: on 18/11/2026 Meta blocked bodies 1 and 3 of the first
round below («too many variables for its length») and accepted 2, 4, 5 and 6
for review. A linter that does not give exactly that verdict is wrong.
"""

from __future__ import annotations

import pytest

from app.market import MARKETS
from app.services import (
    whatsapp_button_bodies,
    whatsapp_button_templates,
    whatsapp_templates,
)
from app.services.whatsapp_template_bodies import (
    META_BODIES_BY_LANGUAGE,
    META_BUTTONS_BY_LANGUAGE,
)
from app.services.whatsapp_template_lint import (
    VAR,
    lint,
    message_problems,
    repeats,
    template_problems,
)

_CLASSES = {
    cls.name: cls
    for cls in (
        *vars(whatsapp_templates).values(),
        *vars(whatsapp_button_templates).values(),
    )
    if isinstance(cls, type)
    and issubclass(cls, whatsapp_templates.WhatsAppTemplate)
    and getattr(cls, "name", None)
}
# Fields that fill a button or the map in the header, not the body (see each class's to_components).
_BUTTON_ONLY_FIELDS = {
    "favorite_alert_he_v1": {"url_path"},
    # MEH-4467: v1's link button plus the stop button's payload.
    "favorite_alert_he_v2": {"url_path", "payload"},
    # MEH-4467: the quick-reply button's payload (the order id), not a body var.
    "product_order_tomorrow_v3": {"payload"},
    # MEH-4467: v4's two quick-reply buttons' payloads (arrive:/cant:).
    "product_order_tomorrow_v4": {"payload", "cant_payload"},
    "product_order_today_v1": {"payload", "cant_payload"},  # MEH-4772
    # Every order text whose link is a button names its own, and the one with
    # a map in the header names those too (MEH-4467).
    **{
        name: {*cls.button_fields, *cls.map_fields}
        for name, cls in _CLASSES.items()
        if issubclass(cls, whatsapp_button_templates.OrderButtonTemplate)
    },
}

ROUND_1 = {
    "product_order_new_v1": (
        "הזמנה חדשה ממהמקור מאת {{1}}: {{2}} פריטים בסך {{3}} ₪, {{4}} ב{{5}} "
        "בשעות {{6}} עד {{7}}. לאישור ההזמנה: {{8}}\nצוות מהמקור",
        False,
    ),
    "product_order_waiting_v1": (
        "הזמנה מחכה לתשובה כבר {{1}} שעות. אם לא תענו עד {{2}}, היא תתבטל. "
        "לתשובה: {{3}}\nצוות מהמקור",
        True,
    ),
    "product_order_confirmed_v1": (
        "ההזמנה שלכם מ{{1}} אושרה: {{2}} ב{{3}} בשעות {{4}} עד {{5}}. "
        "לתשלום לבית העסק: {{6}} ₪. פרטים: {{7}}\nצוות מהמקור",
        False,
    ),
    "product_order_change_v1": (
        "בית העסק {{1}} מציע שינוי בהזמנה שלכם. לצפייה ולאישור: {{2}}\nצוות מהמקור",
        True,
    ),
    "product_order_closed_v1": ("ההזמנה מ{{1}} בוטלה. פרטים: {{2}}\nצוות מהמקור", True),
    "product_order_tomorrow_v1": (
        "תזכורת: מחר {{1}} מ{{2}}, בשעות {{3}} עד {{4}}. לא מסתדר? "
        "אפשר לבטל כאן: {{5}}\nצוות מהמקור",
        True,
    ),
}


@pytest.mark.parametrize("name", sorted(ROUND_1))
def test_reproduces_metas_verdict_of_18_11(name):
    body, meta_accepted = ROUND_1[name]
    assert (lint(body) == []) is meta_accepted, lint(body)


def test_the_blocked_ones_fail_on_the_ratio_metas_message_named():
    for name in ("product_order_new_v1", "product_order_confirmed_v1"):
        assert any("for its length" in p for p in lint(ROUND_1[name][0])), name


@pytest.mark.parametrize(
    ("body", "problem"),
    [
        ("{{1}} מציעים שינוי בהזמנה שלכם, לצפייה ולאישור היכנסו לקישור באתר", "starts"),
        ("ההזמנה שלכם אושרה, לכל הפרטים והשינויים היכנסו לקישור הזה: {{1}}.", "ends"),
        (
            "שלום, ההזמנה שלכם {{1}}, {{2}} אושרה והיא מחכה לכם בבית העסק עכשיו",
            "no word",
        ),
        ("שלום, ההזמנה {{2}} מבית העסק {{1}} אושרה ומחכה לכם לאיסוף היום", "in order"),
        ("שלום {{1}}, הזמנה {{2}} מוכנה {{3}}", "length"),
    ],
)
def test_each_rule_names_what_it_caught(body, problem):
    assert any(problem in p for p in lint(body)), lint(body)


def test_a_body_with_no_variables_passes():
    assert lint("שלום, ההזמנה שלכם התקבלה") == []


# Meta writes an authentication template's text itself; the utility-copy
# rules do not apply (producer_otp_v1 starts with {{1}}), so those are left
# out of the cases rather than skipped (MEH-4443).
@pytest.mark.parametrize(
    ("language", "name"),
    sorted(
        (lang, n)
        for lang, bodies in META_BODIES_BY_LANGUAGE.items()
        for n in bodies
        if _CLASSES[n].meta_category != "AUTHENTICATION"
    ),
)
def test_every_submitted_body_passes(language, name):
    assert lint(META_BODIES_BY_LANGUAGE[language][name]) == []


def test_every_market_language_has_every_template():
    """MEH-4443: one template name, one approved translation per language.
    A market whose language lacks a body another language has would send a
    name Meta has no translation for (132001)."""
    names = {n for bodies in META_BODIES_BY_LANGUAGE.values() for n in bodies}
    for market in MARKETS.values():
        bodies = META_BODIES_BY_LANGUAGE.get(market.whatsapp_language)
        assert bodies is not None, (
            f"{market.code}: no WhatsApp bodies for {market.whatsapp_language!r}"
        )
        assert set(bodies) == names, (market.code, sorted(names - set(bodies)))


@pytest.mark.parametrize(
    ("language", "name"),
    sorted(
        (lang, n) for lang, bodies in META_BODIES_BY_LANGUAGE.items() for n in bodies
    ),
)
def test_every_body_matches_its_template_class(language, name):
    assert name in _CLASSES, f"no template class named {name}"
    body = META_BODIES_BY_LANGUAGE[language][name]
    fields = set(_CLASSES[name].model_fields) - _BUTTON_ONLY_FIELDS.get(name, set())
    assert len(VAR.findall(body)) == len(fields)


@pytest.mark.parametrize("market", sorted(MARKETS))
def test_every_order_template_class_has_a_body(market):
    """Per market language (MEH-4443): a class with no body in that language
    fails even when no other language has it either."""
    bodies = META_BODIES_BY_LANGUAGE.get(MARKETS[market].whatsapp_language, {})
    order = {
        cls.name
        for cls in vars(whatsapp_templates).values()
        if isinstance(cls, type)
        and issubclass(cls, whatsapp_templates.WhatsAppTemplate)
        and getattr(cls, "name", "").startswith("product_order_")
    }
    assert order == set(bodies) & order and order


@pytest.mark.parametrize("market", sorted(MARKETS))
def test_every_template_class_has_a_body(market):
    """Every template the code can send has its approved text in this market's
    language (copied from WhatsApp Manager 9/12/2026, MEH-4443)."""
    bodies = META_BODIES_BY_LANGUAGE.get(MARKETS[market].whatsapp_language, {})
    missing = sorted(set(_CLASSES) - set(bodies))
    assert not missing, f"{market}: no body for {missing}"


def test_only_the_otp_template_skips_the_copy_rules():
    # The skip above is keyed on meta_category; this pins who it covers.
    skipped = {n for n, c in _CLASSES.items() if c.meta_category == "AUTHENTICATION"}
    assert skipped == {"producer_otp_v1"}


# Approved before 30/12/2026, with the button's words in the text above it.
# The list only gets shorter: a new template says a thing once.
_SAID_TWICE = {
    "product_order_tomorrow_v4",
    "product_order_today_v1",
}


@pytest.mark.parametrize(
    ("language", "name"),
    sorted((lang, n) for lang, b in META_BUTTONS_BY_LANGUAGE.items() for n in b),
)
def test_a_button_does_not_repeat_the_text_above_it(language, name):
    buttons = META_BUTTONS_BY_LANGUAGE[language][name]
    text = META_BODIES_BY_LANGUAGE[language][name]
    again = repeats([("text", text), *(("button", b) for b in buttons)])
    assert bool(again) is (name in _SAID_TWICE), again


@pytest.mark.parametrize("name", sorted(whatsapp_button_bodies.BODIES))
def test_every_message_with_a_header_and_buttons_reads_clean(name):
    """The same check as before a submission, on what the server holds."""
    found = message_problems(
        whatsapp_button_bodies.BODIES[name],
        whatsapp_button_bodies.HEADERS[name],
        whatsapp_button_bodies.FOOTER,
        whatsapp_button_bodies.BUTTONS[name],
    )
    assert found == []


GOOD = {
    "text": "האם תגיעו? ענו בכפתור למטה. אם המועד לא מתאים, בית העסק יחזור אליכם.",
    "header": "תזכורת: האיסוף מחר",
    "footer": "צוות מהמקור",
    "buttons": ("אני מגיע/ה לאסוף", "לא מסתדר לי"),
}


def test_a_message_that_says_each_thing_once_passes():
    assert message_problems(**GOOD) == []


@pytest.mark.parametrize(
    ("change", "problem"),
    [
        (
            {"text": "מגיעים? אשרו בכפתור \"אני מגיע/ה לאסוף\"."},
            "text and again in the button",
        ),
        ({"text": "האיסוף מחר, ואנחנו מחכים לכם."}, "header and again in the text"),
        ({"header": "לא מסתדר לי"}, "header and again in the button"),
        ({"text": "לכל הפרטים: mehamakor.co.il/producer"}, "an address in the text"),
        ({"buttons": ("לתשלום ולכל שאר פרטי ההזמנה",)}, "button is"),
        ({"header": "א" * 61}, "header is"),
        ({"footer": "א" * 61}, "footer is"),
        ({"text": "א" * 1025}, "text is"),
    ],
)
def test_each_message_rule_names_what_it_caught(change, problem):
    found = message_problems(**{**GOOD, **change})
    assert any(problem in p for p in found), found


def test_the_shape_meta_takes_is_read_whole():
    template = {
        "name": "x_v1",
        "components": [
            {"type": "HEADER", "format": "TEXT", "text": GOOD["header"]},
            {"type": "BODY", "text": "אני מגיע/ה לאסוף? ענו למטה."},
            {"type": "FOOTER", "text": GOOD["footer"]},
            {"type": "BUTTONS", "buttons": [{"text": b} for b in GOOD["buttons"]]},
        ],
    }
    assert any("again in the button" in p for p in template_problems(template))


@pytest.mark.parametrize(
    "text",
    [
        "בית העסק {{1}} מציע שינוי בהזמנה שלכם. לצפייה ולאישור לוחצים למטה.",
        "בית העסק {{1}} יחזור אליכם עם מחיר, ואז תוכלו לאשר אותו או לוותר.",
    ],
)
def test_words_meta_filed_as_marketing_are_refused(text):
    assert any("offer" in p for p in message_problems(text))


def test_the_same_news_about_her_own_request_passes():
    text = (
        "הבקשה שלכם מחכה לתשובה של בית העסק {{1}}.\nמספר מוזמנים: {{2}}\n"
        "אופן קבלה: {{3}}\nמועד: {{4}}\nנעדכן אתכם כאן כשתהיה תשובה."
    )
    assert message_problems(text, "הבקשה נשלחה", "צוות מהמקור", ("לפרטי הבקשה",)) == []


def test_a_message_that_only_says_there_is_news_is_refused():
    text = "פרסומת · אצל {{1}} יש עדכון חדש:\n\n{{2}}\n\nלכל הפרטים באתר:"
    assert any("says nothing" in p for p in message_problems(text))
    assert message_problems(text.replace("יש עדכון חדש", "השבוע")) == []
