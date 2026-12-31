#!/usr/bin/env python3
"""
Module:   email_tone
Purpose:  One opening, one ending and a short subject in every email (Sapir,
          31/12/2026): the subject drops «מהמקור:», which the sender's name
          already says; the greeting is «שלום»; the sign-off is «צוות מהמקור»
          with no «בברכה,» above it. Dates get dots, like on the site.
Leaves:   the line that says what the site is, the names of the MCP servers,
          and the tests of the frame, which still has to cut the old forms.
Usage:    python3 scripts/codemods/email_tone.py   (safe to run twice)
Related:  email_copy_files.py, which runs before it.
History:  MEH-4467 (creation)
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CODE = ("backend/app/services", "backend/app/routers", "tests")
SKIP = {"email_layout.py", "test_meh3587_email_layout.py", "test_email_hour_ranges.py"}

RULES = [
    (
        re.compile(
            r"""(?<=["'«])מהמקור(?:: | - )(?!אוכל מבתי|החנות שלי|ההזמנות שלי|ניהול|חיבור רשמי|")"""
        ),
        "",
    ),
    (re.compile(r"""^[ \t]*f?"בברכה,\\n"\n""", re.M), ""),
    (re.compile(r"^בברכה,\n(?=צוות מהמקור)", re.M), ""),
    (re.compile(r"""(?<=[(\s]")היי(?=,\\n"$)""", re.M), "שלום"),
    (re.compile(r'f"בברכה,\\n\{TEAM\}"'), "TEAM"),
    (re.compile(r"בברכה,\\nמהמקור"), "צוות מהמקור"),
    (re.compile(r"בברכה,\\n(?=צוות מהמקור)"), ""),
    (re.compile(r'(?<=greeting_html\(")היי(?=,)'), "שלום"),
    (re.compile(r"""(?<=f')היי(?=,\\n\\nהעסק)"""), "שלום"),
    (re.compile(r"יש ללחוץ על (?=הקישור|הכפתור)"), "לחצו על "),
    (re.compile(r"%d/%m/%Y"), "%d.%m.%Y"),
    (re.compile(r"%d/%m(?![/%])"), "%d.%m"),
    (re.compile(r'(?<=,\n        )"מהמקור - "\n        \+ (?=\()'), ""),
]

# «עמוד», like on the site. Only these: the prompts of the AI helpers say «דף»
# to the model, and «דף הבית» stays.
PAGE = re.compile(r"(?<![א-ת])([ובהלמשכ]{0,3})דף(?![א-ת])(?! הבית)")
PAGE_FILES = {
    "auth_notifications_copy.py",
    "booking_copy.py",
    "email_change_guard.py",
    "experience_notifications_copy.py",
    "group_buy_notifications.py",
    "producer_me_writes.py",
    "product_organize.py",
}
PAGE_IN_TESTS = re.compile(
    r"(?<![א-ת])([לב])דף (?=הקבוצה|האירוע|הסדנה|הקורס|ההתחברות|של )"
)

# Where the greeting is a value and not a sentence, and the tests that name it.
EXACT = {
    "backend/app/services/email_layout.py": [
        (
            'return f"היי {first_name}," if (first_name or "").strip() else "היי,"',
            'return f"שלום {first_name}," if (first_name or "").strip() else "שלום,"',
        ),
        ("«היי דנה,», or «היי,»", "«שלום דנה,», or «שלום,»"),
        ('"היי דנה,", or "היי,"', '"שלום דנה,", or "שלום,"'),
    ],
    "tests/test_email_headings.py": [
        ('"היי דנה,"', '"שלום דנה,"'),
        ('"היי,"', '"שלום,"'),
    ],
    "tests/test_meh2151_approval_email_cta.py": [('"היי,"', '"שלום,"')],
    "tests/test_meh4900_names_in_mail.py": [
        ('"היי דנה,"', '"שלום דנה,"'),
        ('"היי,"', '"שלום,"'),
    ],
    "tests/test_onboarding_followup.py": [('"היי ספיר,"', '"שלום ספיר,"')],
    "tests/test_meh226_rejection_reason.py": [
        ("and «בברכה,» appears TWICE", "and the sign-off line appears TWICE"),
        ('and "בברכה," appears TWICE', "and the sign-off line appears TWICE"),
        (
            'body.count("בברכה,\\nצוות מהמקור") == 1',
            'body.splitlines().count("צוות מהמקור") == 1',
        ),
    ],
}


CARD_LOADING = "const CARD_LOADING = '[data-testid=\"checklist-settings-loading\"]';"
# On top of the rules, which read these files too.
ALSO = {
    # The page's own loader now says the same word, so the card is known by its id.
    "frontend/__tests__/AdminSettingsShowsOnce.test.jsx": [
        ("const CARD_LOADING = he.admin.settings.checklist.loading;", CARD_LOADING),
        (
            "document.body.textContent.includes(CARD_LOADING)",
            "document.querySelector(CARD_LOADING)",
        ),
    ],
    "tests/test_meh4189_cloudinary_usage_alert.py": [
        ('"22/12" in body', '"22.12" in body'),
    ],
    "tests/test_meh3587_email_layout.py": [
        ('"לדף של מאפיית רוח השדה"', '"לעמוד של מאפיית רוח השדה"'),
    ],
    # The leak scan covers the copy file too.
    "tests/test_meh2134_approval_email_community.py": [
        (
            '    "backend/app/services/admin_producer_emails.py",\n    "tests/',
            '    "backend/app/services/admin_producer_emails.py",\n'
            '    "backend/app/services/admin_producer_emails_copy.py",\n    "tests/',
        ),
    ],
}
DOCS = {
    "docs/COPY_STYLE.md": [
        ("«השמירה לא הצליחה. נסו שוב.»", "«לא הצלחנו לשמור. נסו שוב.»"),
        (
            "| between brand and title | `\\|` in a page title, `:` in an email subject "
            "| «מהמקור: הסרטון אושר» |",
            "| between brand and title | `\\|` in a page title; an email subject has no "
            "brand, the sender's name says it | «הסרטון אושר» |",
        ),
    ],
    "docs/DATA.md": [("«מהמקור: ", "«"), ("«מהמקור - ", "«")],
}


def swap_exact(table):
    for rel, pairs in table.items():
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        for old, new in pairs:
            text = text.replace(old, new)
        path.write_text(text, encoding="utf-8")


def new_text(path, folder):
    text = path.read_text(encoding="utf-8")
    for pattern, new in RULES:
        text = pattern.sub(new, text)
    if path.name in PAGE_FILES:
        return PAGE.sub(r"\1עמוד", text)
    if folder == "tests":
        return PAGE_IN_TESTS.sub(r"\1עמוד ", text)
    return text


def main():
    check = "--check" in sys.argv
    if not check:
        swap_exact(EXACT)
        swap_exact(ALSO)
        swap_exact(DOCS)
    changed = []
    for folder in CODE[:2] if check else CODE:
        for path in sorted((ROOT / folder).rglob("*.py")):
            rel = path.relative_to(ROOT)
            if path.name in SKIP or str(rel) in EXACT:
                continue
            text = new_text(path, folder)
            if text == path.read_text(encoding="utf-8"):
                continue
            changed.append(rel)
            if not check:
                path.write_text(text, encoding="utf-8")
    print(*changed, sep="\n")
    print(f"{len(changed)} files")
    return 1 if check and changed else 0


if __name__ == "__main__":
    sys.exit(main())
