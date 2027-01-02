"""MEH-2572 (27/12/2026): a sentence that says the business is kosher is not
shown while no current certificate stands behind it, on every public read. The
stored text stays, and the sentence is back with a current certificate. The
texts are what live pages said on 27/12."""

from __future__ import annotations

from datetime import timedelta
from types import SimpleNamespace

import pytest
from fastapi import BackgroundTasks
from app.models import ProducerFaq, ProducerPost
from app.schemas.producer_out import (
    ProducerAdminOut,
    ProducerDetailOut,
    ProducerListOut,
    ProducerOwnerOut,
)
from app.services import chat_business_context
from app.services.dismissed_hints import is_allowed_hint
from app.services.kashrut_claim_words import (
    faq_claims,
    public_text,
    strip_kashrut_claims,
)
from app.services.producer_posts import fire_new_post_alert
from app.services.social_post_queue import build_caption
from app.utils.clock import utc_now
from conftest import make_producer

SHORT = "עוגות גבינה, עוגיות ומארזים מתוקים לשבת ולמתנה, בכשרות מהדרין"
SHORT_SHOWN = "עוגות גבינה, עוגיות ומארזים מתוקים לשבת ולמתנה"
TEXT = "אורטל מכינה גם מארזים מתוקים.\nקיימת תעודת כשרות מהדרין."
TEXT_SHOWN = "אורטל מכינה גם מארזים מתוקים."
BIO = "אני אופה מגיל עשר. המטבח שלי כשר."
BIO_SHOWN = "אני אופה מגיל עשר."


@pytest.mark.parametrize(
    "text, shown",
    [
        (SHORT, SHORT_SHOWN),
        (TEXT, TEXT_SHOWN),
        ("זוגות ושלישיות.\n\nכשר.", "זוגות ושלישיות."),
        (
            "לחודשים.\n\nכשרות: רבנות ירושלים.\nמשלוחים בחמישי.",
            "לחודשים.\n\nמשלוחים בחמישי.",
        ),
        ("פועל בית הקפה \u00abשישו\u00bb, כשר למהדרין.", "פועל בית הקפה \u00abשישו\u00bb."),
        ("פועל בית הקפה \"שישו\", כשר למהדרין.", "פועל בית הקפה \"שישו\"."),
        ("לחם טרי. כשר.\nמשלוחים בחמישי.", "לחם טרי.\nמשלוחים בחמישי."),
        ("כשר. לחם טרי. בהשגחת הרבנות. יש חניה.", "לחם טרי. יש חניה."),
        ("לא רק טעים וטרי, גם כשר. מגיע הביתה.", "מגיע הביתה."),
        # The rule-5a review's cases (27/12): other ways to write a claim,
        ("בהשגחת העדה החרדית. משלוחים בחמישי.", "משלוחים בחמישי."),
        ("הכול בהשגחת צהר. יש חניה.", "יש חניה."),
        ("לחם טרי. בד''ץ בית יוסף.", "לחם טרי."),
        ('כשל"פ. לחם טרי.', "לחם טרי."),
        ("Fresh bread. Glatt.", "Fresh bread."),
        # a denial in another clause,
        ("הבשר לא כשר, העוגות כשרות למהדרין.", None),
        ("אין השגחה, אבל הכול כשר.", None),
        ("אין לנו תעודת כשרות, אבל אנחנו שומרים כשרות.", None),
        # and what is left still reads as Hebrew.
        ("בהשגחת הרב א. כהן. יש חניה.", "יש חניה."),
        ('כשרות: בד"ץ הרב י. לנדא שליט"א. יש חניה.', "יש חניה."),
        ('אנחנו אומרים: "לחם טוב מאוד, לחם כשר". בואו.', "בואו."),
        ("עוגות (פרווה. כשר) טריות. יש חניה.", "יש חניה."),
        ("אם אתם מחפשים לחם טרי, כשר וטעים, הגעתם למקום. מוזמנים.", "מוזמנים."),
        ("✓ לחם טרי ✓ כשר ✓ משלוחים", "✓ לחם טרי ✓ משלוחים"),
        ("✓ לחם טרי ✓ כשר", "✓ לחם טרי"),
        ("• לחם טרי\n• כשר\n• משלוחים", "• לחם טרי\n• משלוחים"),
        ("• כשר\n• לחם טרי", "• לחם טרי"),
        ('בד"צ בית יוסף. יש חניה.', "יש חניה."),
        ("לחם ע.ש. כהן, כשר. בואו.", "לחם ע.ש. כהן. בואו."),
        ("לחם טרי.כשר.משלוחים.", "לחם טרי.משלוחים."),
        ("כשר", None),
        (None, None),
    ],
)
def test_the_claim_goes_and_the_rest_stays(text, shown):
    assert strip_kashrut_claims(text) == shown


@pytest.mark.parametrize(
    "text",
    [
        "הבשר לא כשר: השחיטה כשרה, אבל הבשר לא עובר הכשרה (ניקור, המלחה והדחה).",
        "במשק גם יין בוטיק (בלי תעודת כשרות), זעתר וחליטות.",
        "בנקודת המכירה אין עוד השגחה. סגור בשבת.",
        "  לחם מחמצת!  \n\n יש חניה ",
        "לא בהשגחת הרבנות.",
        "אין לנו כרגע תעודת כשרות.",
        "אין ברשותנו תעודת כשרות.",
        "אנחנו לא עסק כשר.",
        "הירקות בהשגחה חקלאית.",
        "השגחה צמודה על הילדים בסדנה.",
        "בהשגחה פרטית הגעתי לאפייה.",
        "המפעל בהשגחת משרד הבריאות.",
        "אנחנו ליד הרבנות.",
    ],
)
def test_a_denial_and_a_text_without_a_claim_are_not_touched(text):
    assert strip_kashrut_claims(text) == text


def test_an_answer_that_says_no_is_not_a_claim():
    assert faq_claims("אתם כשרים?", "כן")
    assert faq_claims("מה חשוב לדעת?", "הכול בהשגחת הרבנות")
    for yes in ("אין ספק", "אין שום ספק", "לא דאגה, כן", "לא צריך לשאול, ברור"):
        assert faq_claims("אתם כשרים?", yes)
    for no in ("לא, אין לנו תעודה", "אנחנו לא כשרים", "לצערנו לא", "אין לנו תעודה"):
        assert not faq_claims("אתם כשרים?", no)
    assert not faq_claims("יש חניה?", "כן")


def _business(db, *, verified=True, days=None, **fields):
    p = make_producer(db, name="אורטליס")
    p.short_description, p.description, p.owner_bio = SHORT, TEXT, BIO
    p.kashrut_verified_at = utc_now() if verified else None
    p.kashrut_expires_at = None if days is None else utc_now() + timedelta(days=days)
    for name, value in fields.items():
        setattr(p, name, value)
    db.add(ProducerFaq(producer_id=p.id, question="אתם כשרים?", answer="כן"))
    db.add(ProducerFaq(producer_id=p.id, question="יש חניה?", answer="כן"))
    for body in ("קיבלנו תעודת כשרות", "עוגה חדשה בתפריט"):
        db.add(
            ProducerPost(
                producer_id=p.id, body=body, expires_at=utc_now() + timedelta(days=5)
            )
        )
    db.commit()
    db.refresh(p)
    return p


# never checked · lapsed yesterday
@pytest.mark.parametrize("state", [{"verified": False}, {"days": -1}])
def test_the_business_page_holds_the_claims_back(client, db, state):
    p = _business(db, **state)
    page = client.get(f"/producers/{p.id}").json()
    assert page["short_description"] == SHORT_SHOWN
    assert page["description"] == TEXT_SHOWN
    assert page["owner_bio"] == BIO_SHOWN
    assert [f["question"] for f in page["faqs"]] == ["יש חניה?"]
    assert [x["body"] for x in page["posts"]] == ["עוגה חדשה בתפריט"]
    db.refresh(p)
    assert (p.short_description, p.description, p.owner_bio) == (SHORT, TEXT, BIO)


@pytest.mark.parametrize("days", [None, 3])
def test_a_current_certificate_shows_everything(client, db, days):
    p = _business(db, days=days)
    page = client.get(f"/producers/{p.id}").json()
    assert page["short_description"] == SHORT
    assert page["description"] == TEXT
    assert page["owner_bio"] == BIO
    assert len(page["faqs"]) == len(page["posts"]) == 2


def test_the_list_card_and_the_same_row_after_it_lapses(db):
    p = _business(db, days=3)
    assert ProducerListOut.model_validate(p).short_description == SHORT
    p.kashrut_expires_at = utc_now() - timedelta(seconds=1)
    assert ProducerListOut.model_validate(p).short_description == SHORT_SHOWN
    assert ProducerDetailOut.model_validate(p).owner_bio == BIO_SHOWN


@pytest.mark.parametrize("model", [ProducerAdminOut, ProducerOwnerOut])
def test_the_forms_that_save_it_back_get_the_text_as_written(db, model):
    out = model.model_validate(_business(db, days=-1))
    assert (out.short_description, out.description, out.owner_bio) == (SHORT, TEXT, BIO)


def test_the_site_chat_does_not_repeat_it(db):
    p = _business(db, days=-1)
    faqs = [SimpleNamespace(question="אתם כשרים?", answer="כן")]
    data = chat_business_context.facts(p, "מה יש?", faqs=faqs)
    assert data["about"] == SHORT_SHOWN
    assert not data.get("questions_and_answers")
    p.kashrut_expires_at = None
    data = chat_business_context.facts(p, "מה יש?", faqs=faqs)
    assert data["about"] == SHORT
    assert data["questions_and_answers"]


def test_a_brand_post_never_says_it_even_with_a_certificate(db):
    """The post stays up after the certificate ends."""
    p = _business(db, days=3, slug="ortalis")
    assert SHORT_SHOWN in build_caption(p)
    assert "כשר" not in build_caption(p)


def test_the_chat_falls_back_to_the_description_when_the_short_line_is_all_claim(db):
    p = _business(db, days=-1, short_description="כשר למהדרין")
    assert chat_business_context.facts(p, "מה יש?")["about"] == TEXT_SHOWN


@pytest.mark.parametrize("days, told", [(-1, 0), (3, 1)])
def test_followers_are_not_sent_to_a_post_the_page_hides(db, days, told):
    """The claim is on the second line, which the alert itself does not show."""
    p = _business(db, days=days)
    post = ProducerPost(producer_id=p.id, body="חדש אצלנו\nקיבלנו תעודת כשרות")
    tasks = BackgroundTasks()
    fire_new_post_alert(tasks, db, p, post)
    assert len(tasks.tasks) == told


def test_a_rescue_bag_page_uses_the_same_gate():
    lapsed = SimpleNamespace(kashrut_verified_at=None, kashrut_expires_at=None)
    assert public_text(lapsed, SHORT) == SHORT_SHOWN
    lapsed.kashrut_verified_at = utc_now()
    assert public_text(lapsed, SHORT) == SHORT


def test_the_organizer_page_uses_the_same_gate(client, db):
    p = _business(db, days=-1, kind="organizer", slug="shuk-test")
    page = client.get("/organizers/shuk-test").json()
    assert page["short_description"] == SHORT_SHOWN
    assert page["description"] == TEXT_SHOWN
    assert page["owner_bio"] == BIO_SHOWN
    p.kashrut_expires_at = None
    db.commit()
    assert client.get("/organizers/shuk-test").json()["description"] == TEXT


@pytest.mark.parametrize(
    "days, text, hidden",
    [(-1, TEXT, True), (3, TEXT, False), (-1, "לחם טרי, לא כשר.", False)],
)
def test_the_owner_is_told_that_a_sentence_is_hidden(db, days, text, hidden):
    p = _business(db, days=days, description=text, short_description=None)
    p.owner_bio = None
    out = ProducerOwnerOut.model_validate(p)
    assert out.kashrut_text_hidden is hidden
    assert out.description == text


def test_an_offer_can_be_hidden_but_not_the_kashrut_one():
    assert is_allowed_hint("about:delivery_days")
    assert not is_allowed_hint("about:kashrut")
