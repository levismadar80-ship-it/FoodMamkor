"""MEH-4407: the numbers and conditions the site chat states are the ones the
code enforces (Sapir 24/12/2026: «תחקור אם יש שם דברים לא מעודכנים שלא נאכפים
ברמת הקוד»).

The prompt is hand-written, so a rule that changes in the code left the chat
telling the old one: the audit of 24/12 found eleven such sentences. Each test
here ties one sentence to the constant that decides it.
"""

import re

import pytest
from app.limits import BUSINESS_DESCRIPTION_MAX
from app.models.rescue import RESCUE_MAX_QTY_PER_ORDER
from app.routers import chat
from app.services import chat_shared
from app.services import onboarding_followup, owner_assistant, retention_purge
from app.services.chat_site_knowledge import answers_section, faq_section
from app.services import submission_gate as gate

WORDS = {1: "סל אחד", 2: "שני סלים", 3: "שלושה סלים", 4: "ארבעה סלים"}

# What the chat calls each thing the server demands before review.
REVIEW_WORDS = {
    gate.MISSING_IMAGE: "תמונה",
    gate.MISSING_PRODUCT: "מוצר או סדנה",
    gate.MISSING_CATEGORY: "קטגוריה",
    gate.MISSING_LOCATION: "מיקום",
    gate.MISSING_RECEIVING: "איך הלקוחות מקבלים",
    gate.MISSING_PHONE_VERIFIED: "וואטסאפ",
    gate.MISSING_EMAIL_VERIFIED: "מייל",
}


def answer(heading: str) -> str:
    """One hand-written answer (app/data/chat_answers.json), by its question."""
    match = re.search(re.escape(heading) + r"(.*?)(?:\n|\Z)", answers_section())
    assert match, f"no paragraph \"{heading}\" in the chat prompt"
    return match.group(1)


def missing_review_words(text: str, codes: tuple[str, ...]) -> list[str]:
    return [code for code in codes if REVIEW_WORDS.get(code, code) not in text]


def test_signup_answer_names_everything_review_needs() -> None:
    text = answer("**איך נרשמים כבית עסק**")
    assert missing_review_words(text, gate.SUBMISSION_REQUIREMENTS) == []


def test_a_new_requirement_is_caught() -> None:
    text = answer("**איך נרשמים כבית עסק**")
    assert missing_review_words(
        text, (*gate.SUBMISSION_REQUIREMENTS, "opening_hours")
    ) == ["opening_hours"]


def test_owner_assistant_explains_every_requirement() -> None:
    codes = {*gate.SUBMISSION_REQUIREMENTS, *gate.ORGANIZER_SUBMISSION_REQUIREMENTS}
    assert codes - owner_assistant._MISSING.keys() == set()


def test_bag_limit_is_the_enforced_one() -> None:
    assert (
        f"עד {WORDS[RESCUE_MAX_QTY_PER_ORDER]} מאותה הצעה"
        in chat_shared.RESCUE_KNOWLEDGE_TEMPLATE
    )


def test_review_window_is_the_time_a_contact_is_kept() -> None:
    assert f"עד {retention_purge.RAW_RETENTION_DAYS} יום" in answer(
        "**מי יכול לכתוב ביקורת?**"
    )


def faq_answer(question: str) -> str:
    """One of the site's own answers, as the assistant reads it."""
    return next(
        line
        for line in faq_section(lambda _flag: True).split("\n")
        if line.startswith(question)
    )


@pytest.mark.parametrize(
    "text",
    [
        answer("**איך נרשמים כבית עסק**"),
        faq_answer("כמה זמן ועבודה זה דורש ממני?"),
    ],
    ids=["signup", "faq"],
)
def test_review_time_is_the_same_in_both_assistants(text: str) -> None:
    promise = re.search(r"תוך \d+ ימי עסקים", text)
    assert promise and promise.group(0) in owner_assistant._STATUS["pending"]


def test_story_email_names_the_real_length() -> None:
    assert f"{BUSINESS_DESCRIPTION_MAX} תווים" in onboarding_followup._EMAIL_2_BODY
