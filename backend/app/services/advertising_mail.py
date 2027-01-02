# guard-ok: backend/pyproject.toml is edit-denied for CC, so this file cannot join [tool.mypy].files here (MEH-4467 PR)
"""
Module:   advertising_mail
Purpose:  What the law asks of every advertising email Mehamakor sends
          (s. 30A of the Communications Law), in one place: «פרסומת:» at the
          start of the subject, who sent it and how to reach them, and a
          consent whose wording said it is advertising (MEH-4467).
Touches:  nothing. Constants and two pure functions.
Does NOT: send. Does NOT hold the unsubscribe link: each mail has its own.
Related:  app/services/holiday_campaigns.py, app/services/cart_reminder.py
          (its consent versions are in app/models/saved_carts.py),
          app/routers/marketing.py (NEWSLETTER_CONSENT_VERSION)
History:  MEH-4467 (creation, 24/12/2026)
"""

from html import escape

from app.services.email import SUPPORT_REPLY_TO

# s. 30A(e): the word stands at the start of the subject.
# DO NOT make it optional: a subject column holds the text after it.
ADVERTISING_PREFIX = "פרסומת: "
# The sender by name and a way to reach them. «ספיר שנפ» is the operator named
# in the terms and the privacy page (he.json `operator_value`); all three change
# together: tests/test_advertising_mail.py compares them.
SENDER_LINE = f"נשלח על ידי מהמקור (ספיר שנפ). ליצירת קשר ולהסרה: {SUPPORT_REPLY_TO}"
# An advertising email leaves from an address with no mailbox, so an answer
# («הסירו אותי») has to reach a person.
ADVERTISING_REPLY_TO = SUPPORT_REPLY_TO
# Newsletter wordings that told the subscriber the mail includes advertising.
# Up to footer-v4 the form said «updates» only, so those rows get none until
# they agree again. DO NOT add a version whose wording does not say «פרסומת».
NEWSLETTER_ADVERTISING_VERSIONS = (
    "2026-12-footer-v6",
    "2026-12-footer-v7",
    "2026-12-footer-v8",
    "2026-12-footer-v9",
    "2026-12-footer-v10",
    "2026-12-footer-v11",
    "2027-01-footer-v12",
)


def sender_line_html() -> str:
    return escape(SENDER_LINE)
