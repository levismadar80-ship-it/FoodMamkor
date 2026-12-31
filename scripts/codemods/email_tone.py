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
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CODE = ("backend/app/services", "backend/app/routers", "tests")
SKIP = {"email_layout.py", "test_meh3587_email_layout.py", "test_email_hour_ranges.py"}

RULES = [
    (
        re.compile(r"""(?<=["'«])מהמקור: (?!אוכל מבתי|החנות שלי|ההזמנות שלי|ניהול)"""),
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
    (re.compile(r"%d/%m/%Y"), "%d.%m.%Y"),
]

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


def main():
    for rel, pairs in EXACT.items():
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        for old, new in pairs:
            text = text.replace(old, new)
        path.write_text(text, encoding="utf-8")
    changed = []
    for folder in CODE:
        for path in sorted((ROOT / folder).rglob("*.py")):
            if path.name in SKIP or str(path.relative_to(ROOT)) in EXACT:
                continue
            text = before = path.read_text(encoding="utf-8")
            for pattern, new in RULES:
                text = pattern.sub(new, text)
            if text != before:
                path.write_text(text, encoding="utf-8")
                changed.append(path.relative_to(ROOT))
    print(*changed, sep="\n")
    print(f"{len(changed)} files")


if __name__ == "__main__":
    main()
